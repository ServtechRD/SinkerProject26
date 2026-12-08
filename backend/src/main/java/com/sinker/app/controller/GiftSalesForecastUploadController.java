package com.sinker.app.controller;

import com.sinker.app.dto.forecast.UploadResponse;
import com.sinker.app.exception.ExcelParseException;
import com.sinker.app.exception.ResourceNotFoundException;
import com.sinker.app.security.JwtUserPrincipal;
import com.sinker.app.service.ExcelTemplateService;
import com.sinker.app.service.ForecastPeriodResolver;
import com.sinker.app.service.GiftSalesForecastUploadService;
import com.sinker.app.service.PeriodGridService;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/gift-sales-forecast")
public class GiftSalesForecastUploadController {

    private static final Logger log = LoggerFactory.getLogger(GiftSalesForecastUploadController.class);

    private final GiftSalesForecastUploadService uploadService;
    private final ExcelTemplateService templateService;
    private final ForecastPeriodResolver periodResolver;
    private final PeriodGridService periodGridService;

    public GiftSalesForecastUploadController(GiftSalesForecastUploadService uploadService,
                                             ExcelTemplateService templateService,
                                             ForecastPeriodResolver periodResolver,
                                             PeriodGridService periodGridService) {
        this.uploadService = uploadService;
        this.templateService = templateService;
        this.periodResolver = periodResolver;
        this.periodGridService = periodGridService;
    }

    @PostMapping("/upload")
    @PreAuthorize("hasAuthority('sales_forecast.upload')")
    public ResponseEntity<UploadResponse> upload(
            @RequestParam("file") MultipartFile file,
            @RequestParam("periodRef") String periodRef,
            @RequestParam("channel") String channel,
            @AuthenticationPrincipal JwtUserPrincipal principal) {

        log.info("POST /api/gift-sales-forecast/upload - user={}, periodRef={}, channel={}",
                principal.getUserId(), periodRef, channel);

        UploadResponse response = uploadService.upload(file, periodRef, channel,
                principal.getUserId(), principal.getRoleCode());

        return ResponseEntity.ok(response);
    }

    @GetMapping("/template")
    @PreAuthorize("hasAnyAuthority('sales_forecast.upload', 'sales_forecast.view')")
    public ResponseEntity<byte[]> downloadTemplate(
            @RequestParam("channel") String channel,
            @RequestParam("periodRef") String periodRef,
            @AuthenticationPrincipal JwtUserPrincipal principal,
            Authentication authentication) {
        log.info("GET /api/gift-sales-forecast/template?channel={}&periodRef={}", channel, periodRef);

        Set<String> authorities = authentication.getAuthorities().stream()
                .map(GrantedAuthority::getAuthority)
                .collect(Collectors.toSet());
        // 範本會預填該通路業務資料，先確認使用者可存取該通路
        periodGridService.checkTemplateAccess(principal.getUserId(), principal.getRoleCode(), channel, authorities);

        ForecastPeriodResolver.Resolved period = periodResolver.resolve(periodRef);
        byte[] excelBytes = templateService.generateTemplate(channel, period,
                periodGridService.giftGrid(periodRef, channel));

        String filename = ExcelTemplateService.filename("禮品銷售預估量上傳範本_", channel, period.label());
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.parseMediaType(
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"));
        headers.setContentDisposition(
                ContentDisposition.attachment()
                        .filename(filename, StandardCharsets.UTF_8)
                        .build());
        headers.setContentLength(excelBytes.length);

        return new ResponseEntity<>(excelBytes, headers, HttpStatus.OK);
    }

    @ExceptionHandler(ExcelParseException.class)
    public ResponseEntity<Map<String, Object>> handleExcelParseException(
            ExcelParseException ex, HttpServletRequest request) {
        return buildErrorResponse(HttpStatus.BAD_REQUEST, "Validation failed",
                ex.getErrors(), request.getRequestURI());
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<Map<String, Object>> handleIllegalArgument(
            IllegalArgumentException ex, HttpServletRequest request) {
        return buildErrorResponse(HttpStatus.BAD_REQUEST, "Bad Request",
                List.of(ex.getMessage()), request.getRequestURI());
    }

    @ExceptionHandler(ResourceNotFoundException.class)
    public ResponseEntity<Map<String, Object>> handleNotFound(
            ResourceNotFoundException ex, HttpServletRequest request) {
        return buildErrorResponse(HttpStatus.NOT_FOUND, "Not Found",
                List.of(ex.getMessage()), request.getRequestURI());
    }

    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<Map<String, Object>> handleAccessDenied(
            AccessDeniedException ex, HttpServletRequest request) {
        return buildErrorResponse(HttpStatus.FORBIDDEN, "Forbidden",
                List.of(ex.getMessage()), request.getRequestURI());
    }

    private ResponseEntity<Map<String, Object>> buildErrorResponse(
            HttpStatus status, String error, List<String> details, String path) {
        return ResponseEntity.status(status).body(Map.of(
                "timestamp", LocalDateTime.now().toString(),
                "status", status.value(),
                "error", error,
                "details", details,
                "path", path
        ));
    }
}
