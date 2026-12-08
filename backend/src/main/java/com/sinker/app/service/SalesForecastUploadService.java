package com.sinker.app.service;

import com.sinker.app.config.ChannelProperties;
import com.sinker.app.entity.SalesForecast;
import com.sinker.app.entity.SalesForecastConfig;
import com.sinker.app.dto.forecast.UploadResponse;
import com.sinker.app.dto.reference.ProductDTO;
import com.sinker.app.exception.ExcelParseException;
import com.sinker.app.exception.ResourceNotFoundException;
import com.sinker.app.repository.SalesForecastConfigRepository;
import com.sinker.app.repository.SalesForecastRepository;
import com.sinker.app.service.ForecastTemplateParser.MonthValue;
import com.sinker.app.service.ForecastTemplateParser.TemplateRow;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

@Service
public class SalesForecastUploadService {

    private static final Logger log = LoggerFactory.getLogger(SalesForecastUploadService.class);

    private static final DateTimeFormatter VERSION_FORMATTER =
            DateTimeFormatter.ofPattern("yyyy/MM/dd HH:mm:ss");

    private final SalesForecastRepository forecastRepository;
    private final SalesForecastConfigRepository configRepository;
    private final ForecastPeriodResolver periodResolver;
    private final ForecastTemplateParser templateParser;
    private final ErpProductService erpProductService;
    private final JdbcTemplate jdbcTemplate;
    private final ForecastEditGuard editGuard;
    private final ChannelProperties channelProperties;
    private final RemarkWriter remarkWriter;

    public SalesForecastUploadService(SalesForecastRepository forecastRepository,
                                      SalesForecastConfigRepository configRepository,
                                      ForecastPeriodResolver periodResolver,
                                      ForecastTemplateParser templateParser,
                                      ErpProductService erpProductService,
                                      JdbcTemplate jdbcTemplate,
                                      ForecastEditGuard editGuard,
                                      ChannelProperties channelProperties,
                                      RemarkWriter remarkWriter) {
        this.forecastRepository = forecastRepository;
        this.configRepository = configRepository;
        this.periodResolver = periodResolver;
        this.templateParser = templateParser;
        this.erpProductService = erpProductService;
        this.jdbcTemplate = jdbcTemplate;
        this.editGuard = editGuard;
        this.channelProperties = channelProperties;
        this.remarkWriter = remarkWriter;
    }

    @Transactional
    public UploadResponse upload(MultipartFile file, String periodRef, String channel,
                                 Long userId, String roleCode) {
        long startTime = System.currentTimeMillis();
        log.info("Starting upload: user={}, periodRef={}, channel={}", userId, periodRef, channel);

        // 1. 驗證通路
        if (!channelProperties.isValid(channel)) {
            throw new IllegalArgumentException("Invalid channel: " + channel);
        }

        // 2. 解析預估期間 → 月份清單
        List<String> months = periodResolver.resolve(periodRef).months();

        // 3. 逐月檢查設定存在且可編輯（任一月不通過就整批拒絕）
        for (String month : months) {
            SalesForecastConfig config = configRepository.findByMonth(month)
                    .orElseThrow(() -> new ResourceNotFoundException("Month " + month + " not configured"));
            editGuard.assertBusinessEditable(config, channel);
        }

        // 4. 通路歸屬（admin 免檢）
        if (!"admin".equals(roleCode)) {
            checkChannelOwnership(userId, channel);
        }

        // 5. 副檔名與解析（新版範本）
        String filename = file.getOriginalFilename();
        if (filename == null || (!filename.toLowerCase().endsWith(".csv") && !filename.toLowerCase().endsWith(".xlsx"))) {
            throw new IllegalArgumentException("Only .csv or .xlsx files are accepted");
        }
        List<TemplateRow> rows = templateParser.parse(file, months);
        if (rows.isEmpty()) {
            throw new ExcelParseException(filename.toLowerCase().endsWith(".csv")
                    ? "CSV file has no data rows" : "Excel file has no data rows");
        }

        // 6. 品號必須存在於系統中；不存在只提示不能上傳，不覆蓋寫入
        Set<String> invalidProductCodes = new LinkedHashSet<>();
        for (TemplateRow row : rows) {
            String code = row.productCode() != null ? row.productCode().trim() : null;
            if (!StringUtils.hasText(code)) {
                invalidProductCodes.add("（空白品號）");
            } else if (!erpProductService.validateProduct(code)) {
                invalidProductCodes.add(code);
            }
        }
        if (!invalidProductCodes.isEmpty()) {
            throw new ExcelParseException(List.of("以下品號不存在於系統中，無法上傳：" + String.join("、", invalidProductCodes)));
        }

        // 7. 以上檢查全部通過後才開始刪除與寫入；各月共用同一版本字串
        LocalDateTime now = LocalDateTime.now();
        String version = now.format(VERSION_FORMATTER) + "(" + channel + ")";
        Map<String, ProductDTO> productCache = new HashMap<>();
        int total = 0;

        for (int i = 0; i < months.size(); i++) {
            String month = months.get(i);
            forecastRepository.deleteBusinessRowsByMonthAndChannel(month, channel);

            List<SalesForecast> entities = new ArrayList<>();
            for (TemplateRow row : rows) {
                MonthValue value = row.values().get(i);
                String productCode = row.productCode().trim();
                // 產品主檔存在時一律以主檔欄位為準，避免上傳內容與系統不一致
                ProductDTO product = productCache.computeIfAbsent(productCode,
                        k -> erpProductService.findProduct(k).orElse(null));

                SalesForecast sf = new SalesForecast();
                sf.setMonth(month);
                sf.setChannel(channel);
                sf.setProductCode(productCode);
                sf.setProductName(row.productName());
                if (product != null) {
                    sf.setCategory(product.getCategoryName());
                    sf.setSpec(product.getSpec());
                    sf.setProductCode(product.getCode());
                    sf.setProductName(product.getName());
                    sf.setWarehouseLocation(product.getWarehouseLocation());
                }
                sf.setQuantity(value.quantity());
                remarkWriter.onCreate(sf, value.remark(), userId);
                sf.setVersion(version);
                sf.setIsModified(false);
                sf.setCreatedAt(now);
                sf.setUpdatedAt(now);
                entities.add(sf);
            }
            forecastRepository.saveAll(entities);
            total += entities.size();
        }

        long duration = System.currentTimeMillis() - startTime;
        log.info("Upload complete: user={}, months={}, channel={}, rows={}, version={}, duration={}ms",
                userId, months, channel, total, version, duration);

        return new UploadResponse(total, version, now, months, channel);
    }

    private void checkChannelOwnership(Long userId, String channel) {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sales_channels_users WHERE user_id = ? AND channel = ?",
                Integer.class, userId, channel);
        if (count == null || count == 0) {
            throw new AccessDeniedException("No permission for channel: " + channel);
        }
    }

    public static class BadRequestException extends RuntimeException {
        private final List<String> details;

        public BadRequestException(String message) {
            super(message);
            this.details = List.of(message);
        }

        public BadRequestException(List<String> details) {
            super(String.join("; ", details));
            this.details = details;
        }

        public List<String> getDetails() { return details; }
    }
}
