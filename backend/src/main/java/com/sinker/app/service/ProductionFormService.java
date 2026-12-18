package com.sinker.app.service;

import com.sinker.app.config.ChannelProperties;
import com.sinker.app.dto.forecast.ChannelRemarkDTO;
import com.sinker.app.dto.forecast.FormSummaryResponse;
import com.sinker.app.dto.forecast.FormSummaryRowDTO;
import com.sinker.app.dto.productionplan.ProductionFormChannelDTO;
import com.sinker.app.dto.productionplan.ProductionFormRangeResponse;
import com.sinker.app.dto.productionplan.ProductionFormRowDTO;
import com.sinker.app.entity.InventorySalesForecast;
import com.sinker.app.entity.ProductionForm;
import com.sinker.app.entity.SalesForecast;
import com.sinker.app.repository.InventorySalesForecastRepository;
import com.sinker.app.repository.ProductionFormRepository;
import com.sinker.app.repository.SalesForecastFormVersionRepository;
import com.sinker.app.repository.SalesForecastRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;
import java.util.stream.Collectors;

import static com.sinker.app.util.MonthRangeUtil.listMonthsInRange;
import static com.sinker.app.util.MonthRangeUtil.validateMonthRange;

@Service
public class ProductionFormService {

    private static final Logger log = LoggerFactory.getLogger(ProductionFormService.class);
    private static final List<String> MONTH_KEYS = List.of("2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12");

    private final SalesForecastRepository salesForecastRepository;
    private final InventorySalesForecastRepository inventoryForecastRepository;
    private final ProductionFormRepository productionFormRepository;
    private final FormSummaryService formSummaryService;
    private final SalesForecastFormVersionRepository formVersionRepository;
    private final List<String> channelOrder;
    private final BusinessRemarkService businessRemarkService;

    public ProductionFormService(SalesForecastRepository salesForecastRepository,
                                 InventorySalesForecastRepository inventoryForecastRepository,
                                 ProductionFormRepository productionFormRepository,
                                 FormSummaryService formSummaryService,
                                 SalesForecastFormVersionRepository formVersionRepository,
                                 ChannelProperties channelProperties,
                                 BusinessRemarkService businessRemarkService) {
        this.businessRemarkService = businessRemarkService;
        this.salesForecastRepository = salesForecastRepository;
        this.inventoryForecastRepository = inventoryForecastRepository;
        this.productionFormRepository = productionFormRepository;
        this.formSummaryService = formSummaryService;
        this.formVersionRepository = formVersionRepository;
        this.channelOrder = channelProperties.channels();
    }

    /**
     * Build production form data for the given year.
     * Products = union from sales forecast (months 2-12). Channel months from sales forecast, aggregate months from inventory integration 修改後小計.
     */
    @Transactional(readOnly = true)
    public List<ProductionFormRowDTO> getProductionForm(int year) {
        log.info("Building production form for year {}", year);

        Map<ProductKey, ProductInfo> productMap = new LinkedHashMap<>();
        Map<ProductKey, Map<String, Map<String, BigDecimal>>> channelMonths = new LinkedHashMap<>(); // product -> channel -> monthKey -> qty
        Map<ProductKey, Map<String, BigDecimal>> aggregateMonths = new LinkedHashMap<>(); // product -> monthKey -> modified_subtotal
        Map<String, ProductionForm> formByProduct = productionFormRepository.findByYearOrderByProductCodeAsc(year)
                .stream().collect(Collectors.toMap(ProductionForm::getProductCode, f -> f, (a, b) -> a));

        for (String monthKey : MONTH_KEYS) {
            String month = year + String.format("%02d", Integer.parseInt(monthKey));

            List<String> versions = salesForecastRepository.findDistinctVersionsByMonth(month);
            if (!versions.isEmpty()) {
                List<SalesForecast> forecasts = salesForecastRepository.findByMonthAndVersion(month, versions.get(0));
                for (SalesForecast f : forecasts) {
                    ProductKey key = new ProductKey(f.getProductCode(), f.getWarehouseLocation(), f.getCategory(), f.getSpec(), f.getProductName());
                    productMap.putIfAbsent(key, new ProductInfo(f.getWarehouseLocation(), f.getCategory(), f.getSpec(), f.getProductName(), f.getProductCode()));
                    channelMonths
                            .computeIfAbsent(key, k -> new LinkedHashMap<>())
                            .computeIfAbsent(f.getChannel(), c -> new LinkedHashMap<>())
                            .put(monthKey, f.getQuantity());
                }
            }

            List<String> invVersions = inventoryForecastRepository.findDistinctVersionsByMonth(month);
            if (!invVersions.isEmpty()) {
                List<InventorySalesForecast> inv = inventoryForecastRepository.findByMonthAndVersionOrderByProductCodeAsc(month, invVersions.get(0));
                for (InventorySalesForecast i : inv) {
                    ProductKey key = new ProductKey(i.getProductCode(), i.getWarehouseLocation(), i.getCategory(), i.getSpec(), i.getProductName());
                    productMap.putIfAbsent(key, new ProductInfo(i.getWarehouseLocation(), i.getCategory(), i.getSpec(), i.getProductName(), i.getProductCode()));
                    aggregateMonths
                            .computeIfAbsent(key, k -> new LinkedHashMap<>())
                            .put(monthKey, i.getModifiedSubtotal() != null ? i.getModifiedSubtotal() : BigDecimal.ZERO);
                }
            }
        }

        List<ProductionFormRowDTO> rows = new ArrayList<>();
        for (Map.Entry<ProductKey, ProductInfo> e : productMap.entrySet()) {
            ProductKey key = e.getKey();
            ProductInfo info = e.getValue();
            ProductionFormRowDTO row = new ProductionFormRowDTO();
            row.setWarehouseLocation(info.warehouseLocation);
            row.setCategory(info.category);
            row.setSpec(info.spec);
            row.setProductName(info.productName);
            row.setProductCode(info.productCode);

            Map<String, Map<String, BigDecimal>> chan = channelMonths.getOrDefault(key, new LinkedHashMap<>());
            BigDecimal originalForecast = BigDecimal.ZERO;
            for (String ch : channelOrder) {
                ProductionFormChannelDTO cd = new ProductionFormChannelDTO();
                cd.setChannel(ch);
                Map<String, BigDecimal> months = chan.getOrDefault(ch, new LinkedHashMap<>());
                BigDecimal channelTotal = BigDecimal.ZERO;
                for (String mk : MONTH_KEYS) {
                    BigDecimal v = months.getOrDefault(mk, BigDecimal.ZERO);
                    cd.getMonths().put(mk, v);
                    channelTotal = channelTotal.add(v);
                }
                cd.setTotal(channelTotal);
                originalForecast = originalForecast.add(channelTotal);
                row.getChannelData().add(cd);
            }
            row.setOriginalForecast(originalForecast);

            Map<String, BigDecimal> agg = aggregateMonths.getOrDefault(key, new LinkedHashMap<>());
            BigDecimal aggregateSum = BigDecimal.ZERO;
            for (String mk : MONTH_KEYS) {
                BigDecimal v = agg.getOrDefault(mk, BigDecimal.ZERO);
                row.getAggregateMonths().put(mk, v);
                aggregateSum = aggregateSum.add(v);
            }
            ProductionForm form = formByProduct.get(key.productCode);
            BigDecimal buffer = form != null ? form.getBufferQuantity() : BigDecimal.ZERO;
            row.setBufferQuantity(buffer);
            row.setAggregateTotal(aggregateSum.add(buffer));
            row.setDifference(originalForecast.subtract(row.getAggregateTotal()));
            row.setRemarks(form != null ? form.getRemarks() : null);
            row.setProductionFormId(form != null ? form.getId() : null);
            rows.add(row);
        }

        rows.sort(Comparator.comparing(ProductionFormRowDTO::getCategory)
                .thenComparing(ProductionFormRowDTO::getSpec)
                .thenComparing(ProductionFormRowDTO::getProductCode));
        log.info("Production form rows: {}", rows.size());
        return rows;
    }

    /**
     * 列出庫存銷量預估量整合表單在 [startMonth, endMonth] 內出現過的版本（最多查詢 4 個月）。
     */
    @Transactional(readOnly = true)
    public List<String> listInventoryVersionsInRange(String startMonth, String endMonth) {
        validateMonthRange(startMonth, endMonth);
        return inventoryForecastRepository.findDistinctVersionsByMonthBetween(startMonth, endMonth);
    }

    /**
     * 依查詢起始/結束月份與庫存整合版本取得生產表單。
     * 產品來自庫存整合表單；各通路每月數量與合計來自銷售預估量表單最後版本；合計為各通路每月加總，total 為合計欄位加總；原始預估/差異/備註取自銷售預估量表單最後版本。
     */
    @Transactional(readOnly = true)
    public ProductionFormRangeResponse getProductionFormByMonthRange(String startMonth, String endMonth, String inventoryVersion) {
        validateMonthRange(startMonth, endMonth);
        if (inventoryVersion == null || inventoryVersion.isEmpty()) {
            throw new IllegalArgumentException("version is required");
        }
        List<String> monthKeys = listMonthsInRange(startMonth, endMonth);
        List<String> versions = inventoryForecastRepository.findDistinctVersionsByMonthBetween(startMonth, endMonth);
        if (!versions.contains(inventoryVersion)) {
            throw new IllegalArgumentException("Selected version not found in range");
        }

        Map<ProductKey, ProductInfo> productMap = new LinkedHashMap<>();
        for (String month : monthKeys) {
            List<InventorySalesForecast> inv = inventoryForecastRepository.findByMonthAndVersionOrderByProductCodeAsc(month, inventoryVersion);
            for (InventorySalesForecast i : inv) {
                ProductKey key = new ProductKey(i.getProductCode(), i.getWarehouseLocation(), i.getCategory(), i.getSpec(), i.getProductName());
                productMap.putIfAbsent(key, new ProductInfo(i.getWarehouseLocation(), i.getCategory(), i.getSpec(), i.getProductName(), i.getProductCode()));
            }
        }

        // productKey -> month -> list of 12 channel quantities (currentQty from form summary)
        Map<ProductKey, Map<String, List<BigDecimal>>> channelDataByProductMonth = new LinkedHashMap<>();
        Map<ProductKey, BigDecimal> originalForecastSum = new LinkedHashMap<>();
        Map<ProductKey, BigDecimal> differenceSum = new LinkedHashMap<>();
        Map<ProductKey, String> remarksFirst = new LinkedHashMap<>();
        // 各月業務備註（月份與業務資料同為 YYYYMM），依月份順序保存
        Map<String, Map<String, List<ChannelRemarkDTO>>> salesRemarksByMonth = new LinkedHashMap<>();
        for (String month : monthKeys) {
            salesRemarksByMonth.put(month, businessRemarkService.collect(month));
            Integer lastFormVersion = formVersionRepository.findByMonthOrderByVersionNoDesc(month).stream()
                    .findFirst()
                    .map(v -> v.getVersionNo())
                    .orElse(null);
            FormSummaryResponse fs = formSummaryService.getFormSummary(month, lastFormVersion);
            if (fs == null || fs.getRows() == null) continue;
            for (FormSummaryRowDTO r : fs.getRows()) {
                String pk = r.getProductCode();
                if (pk == null) continue;
                ProductKey key = new ProductKey(pk, r.getWarehouseLocation(), r.getCategory(), r.getSpec(), r.getProductName());
                List<BigDecimal> channelQtys = new ArrayList<>();
                BigDecimal prevSum = BigDecimal.ZERO;
                BigDecimal currSum = BigDecimal.ZERO;
                if (r.getChannelCells() != null) {
                    for (var c : r.getChannelCells()) {
                        BigDecimal prev = c.getPreviousQty() != null ? c.getPreviousQty() : BigDecimal.ZERO;
                        BigDecimal curr = c.getCurrentQty() != null ? c.getCurrentQty() : BigDecimal.ZERO;
                        channelQtys.add(curr);
                        prevSum = prevSum.add(prev);
                        currSum = currSum.add(curr);
                    }
                }
                while (channelQtys.size() < channelOrder.size()) {
                    channelQtys.add(BigDecimal.ZERO);
                }
                channelDataByProductMonth.computeIfAbsent(key, k -> new LinkedHashMap<>()).put(month, channelQtys);
                BigDecimal diff = prevSum.subtract(currSum).setScale(2, RoundingMode.HALF_UP);
                originalForecastSum.merge(key, prevSum, BigDecimal::add);
                differenceSum.merge(key, diff, BigDecimal::add);
                // 生管備註與銷售預估量表單一致：取該月最後版本此品號的「生管備註（修改原因）」，跨月依月份以「；」串接
                String planner = r.getPlannerRemark();
                if (planner != null && !planner.isBlank()) {
                    remarksFirst.merge(key, planner.trim(), (a, b) -> a + "；" + b);
                }
            }
        }

        List<ProductionFormRowDTO> rows = new ArrayList<>();
        for (Map.Entry<ProductKey, ProductInfo> e : productMap.entrySet()) {
            ProductKey key = e.getKey();
            ProductInfo info = e.getValue();
            ProductionFormRowDTO row = new ProductionFormRowDTO();
            row.setWarehouseLocation(info.warehouseLocation);
            row.setCategory(info.category);
            row.setSpec(info.spec);
            row.setProductName(info.productName);
            row.setProductCode(info.productCode);
            row.setChannelData(new ArrayList<>());
            Map<String, List<BigDecimal>> productChannelMonths = channelDataByProductMonth.getOrDefault(key, new LinkedHashMap<>());

            for (int chIdx = 0; chIdx < channelOrder.size(); chIdx++) {
                ProductionFormChannelDTO cd = new ProductionFormChannelDTO();
                cd.setChannel(channelOrder.get(chIdx));
                BigDecimal channelTotal = BigDecimal.ZERO;
                for (String m : monthKeys) {
                    List<BigDecimal> list = productChannelMonths.get(m);
                    BigDecimal v = (list != null && chIdx < list.size()) ? list.get(chIdx) : BigDecimal.ZERO;
                    cd.getMonths().put(m, v);
                    channelTotal = channelTotal.add(v);
                }
                cd.setTotal(channelTotal);
                row.getChannelData().add(cd);
            }

            Map<String, BigDecimal> agg = new LinkedHashMap<>();
            BigDecimal aggregateTotal = BigDecimal.ZERO;
            for (String m : monthKeys) {
                BigDecimal sum = BigDecimal.ZERO;
                for (ProductionFormChannelDTO cd : row.getChannelData()) {
                    sum = sum.add(cd.getMonths().getOrDefault(m, BigDecimal.ZERO));
                }
                agg.put(m, sum);
                aggregateTotal = aggregateTotal.add(sum);
            }
            row.setAggregateMonths(agg);
            row.setBufferQuantity(BigDecimal.ZERO);
            row.setAggregateTotal(aggregateTotal);
            row.setOriginalForecast(originalForecastSum.getOrDefault(key, BigDecimal.ZERO));
            row.setDifference(differenceSum.getOrDefault(key, BigDecimal.ZERO));
            row.setRemarks(remarksFirst.get(key));
            // 先月份、再通路（collect 內已依通路排序）
            for (Map<String, List<ChannelRemarkDTO>> monthRemarks : salesRemarksByMonth.values()) {
                row.getSalesRemarks().addAll(monthRemarks.getOrDefault(info.productCode, List.of()));
            }
            rows.add(row);
        }
        rows.sort(Comparator.comparing(ProductionFormRowDTO::getCategory)
                .thenComparing(ProductionFormRowDTO::getSpec)
                .thenComparing(ProductionFormRowDTO::getProductCode));

        ProductionFormRangeResponse resp = new ProductionFormRangeResponse();
        resp.setMonthKeys(monthKeys);
        resp.setChannelOrder(new ArrayList<>(channelOrder));
        resp.setVersions(versions);
        resp.setRows(rows);
        return resp;
    }

    @Transactional
    public ProductionFormRowDTO updateBuffer(Integer year, String productCode, BigDecimal bufferQuantity) {
        ProductionForm form = productionFormRepository.findByYearAndProductCode(year, productCode)
                .orElseGet(() -> {
                    ProductionForm newForm = new ProductionForm();
                    newForm.setYear(year);
                    newForm.setProductCode(productCode);
                    newForm.setBufferQuantity(bufferQuantity != null ? bufferQuantity : BigDecimal.ZERO);
                    return productionFormRepository.save(newForm);
                });
        form.setBufferQuantity(bufferQuantity != null ? bufferQuantity : BigDecimal.ZERO);
        productionFormRepository.save(form);
        return null;
    }

    private static class ProductKey {
        final String productCode;
        final String warehouseLocation;
        final String category;
        final String spec;
        final String productName;

        ProductKey(String productCode, String warehouseLocation, String category, String spec, String productName) {
            this.productCode = productCode;
            this.warehouseLocation = warehouseLocation != null ? warehouseLocation : "";
            this.category = category != null ? category : "";
            this.spec = spec != null ? spec : "";
            this.productName = productName != null ? productName : "";
        }

        @Override
        public boolean equals(Object o) {
            if (this == o) return true;
            if (o == null || getClass() != o.getClass()) return false;
            ProductKey that = (ProductKey) o;
            return Objects.equals(productCode, that.productCode);
        }

        @Override
        public int hashCode() {
            return Objects.hash(productCode);
        }
    }

    private static class ProductInfo {
        final String warehouseLocation;
        final String category;
        final String spec;
        final String productName;
        final String productCode;

        ProductInfo(String warehouseLocation, String category, String spec, String productName, String productCode) {
            this.warehouseLocation = warehouseLocation;
            this.category = category;
            this.spec = spec;
            this.productName = productName;
            this.productCode = productCode;
        }
    }
}
