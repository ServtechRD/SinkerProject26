package com.sinker.app.controller;

import com.sinker.app.dto.forecast.CopyVersionResponse;
import com.sinker.app.dto.forecast.CreateForecastRequest;
import com.sinker.app.dto.forecast.ForecastResponse;
import com.sinker.app.dto.forecast.FormSummaryResponse;
import com.sinker.app.dto.forecast.FormVersionListItemDTO;
import com.sinker.app.dto.forecast.IntegrationRowDTO;
import com.sinker.app.dto.forecast.PeriodGridResponse;
import com.sinker.app.dto.forecast.SaveFormSummaryVersionRequest;
import com.sinker.app.dto.forecast.SaveVersionReasonRequest;
import com.sinker.app.dto.forecast.UpdateForecastRequest;
import com.sinker.app.dto.forecast.VersionDiffItemDTO;
import com.sinker.app.dto.forecast.VersionInfo;
import com.sinker.app.exception.ResourceNotFoundException;
import com.sinker.app.security.JwtUserPrincipal;
import com.sinker.app.service.ForecastIntegrationService;
import com.sinker.app.service.FormSummaryService;
import com.sinker.app.service.PeriodGridService;
import com.sinker.app.service.SalesForecastService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import jakarta.validation.Valid;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/sales-forecast")
public class SalesForecastController {

    private static final Logger log = LoggerFactory.getLogger(SalesForecastController.class);

    private final SalesForecastService forecastService;
    private final ForecastIntegrationService integrationService;
    private final FormSummaryService formSummaryService;

    private final PeriodGridService periodGridService;

    public SalesForecastController(SalesForecastService forecastService,
                                    ForecastIntegrationService integrationService,
                                    FormSummaryService formSummaryService,
                                    PeriodGridService periodGridService) {
        this.forecastService = forecastService;
        this.integrationService = integrationService;
        this.formSummaryService = formSummaryService;
        this.periodGridService = periodGridService;
    }

    @GetMapping("/period-grid")
    @PreAuthorize("hasAnyAuthority('sales_forecast.view', 'sales_forecast.view_own')")
    public ResponseEntity<PeriodGridResponse> getPeriodGrid(
            @RequestParam String periodRef,
            @RequestParam String channel,
            @AuthenticationPrincipal JwtUserPrincipal principal,
            Authentication authentication) {
        Set<String> authorities = authentication.getAuthorities().stream()
                .map(GrantedAuthority::getAuthority)
                .collect(Collectors.toSet());
        // view_own 只能查自己負責的通路，與既有查詢端點一致
        periodGridService.checkViewPermission(principal.getUserId(), channel, authorities);
        return ResponseEntity.ok(periodGridService.salesGrid(periodRef, channel));
    }

    @GetMapping
    @PreAuthorize("hasAnyAuthority('sales_forecast.view', 'sales_forecast.view_own')")
    public ResponseEntity<List<ForecastResponse>> queryForecasts(
            @RequestParam String month,
            @RequestParam String channel,
            @RequestParam(required = false) String version,
            @AuthenticationPrincipal JwtUserPrincipal principal,
            Authentication authentication) {

        log.info("GET /api/sales-forecast - user={}, month={}, channel={}, version={}",
                principal.getUserId(), month, channel, version);

        // Validate required parameters
        if (month == null || month.isEmpty()) {
            throw new IllegalArgumentException("Missing required parameter: month");
        }
        if (channel == null || channel.isEmpty()) {
            throw new IllegalArgumentException("Missing required parameter: channel");
        }

        // Extract authorities
        Set<String> authorities = authentication.getAuthorities().stream()
                .map(GrantedAuthority::getAuthority)
                .collect(Collectors.toSet());

        List<ForecastResponse> forecasts = forecastService.queryForecasts(
                month, channel, version, principal.getUserId(), authorities);

        return ResponseEntity.ok(forecasts);
    }

    @GetMapping("/form-summary")
    @PreAuthorize("hasAuthority('sales_forecast.update_after_closed')")
    public ResponseEntity<FormSummaryResponse> getFormSummary(
            @RequestParam String month,
            @RequestParam(required = false) Integer version_no,
            @AuthenticationPrincipal JwtUserPrincipal principal) {

        log.info("GET /api/sales-forecast/form-summary - user={}, month={}, version_no={}", principal.getUserId(), month, version_no);

        if (month == null || month.isEmpty()) {
            throw new IllegalArgumentException("Missing required parameter: month");
        }

        FormSummaryResponse response = formSummaryService.getFormSummary(month, version_no);
        return ResponseEntity.ok(response);
    }

    @GetMapping("/form-versions")
    @PreAuthorize("hasAuthority('sales_forecast.update_after_closed')")
    public ResponseEntity<List<FormVersionListItemDTO>> listFormVersions(
            @RequestParam String month,
            @AuthenticationPrincipal JwtUserPrincipal principal) {

        log.info("GET /api/sales-forecast/form-versions - user={}, month={}", principal.getUserId(), month);

        if (month == null || month.isEmpty()) {
            throw new IllegalArgumentException("Missing required parameter: month");
        }

        return ResponseEntity.ok(formSummaryService.listFormVersions(month));
    }

    @PostMapping("/form-summary/save-version")
    @PreAuthorize("hasAuthority('sales_forecast.update_after_closed')")
    public ResponseEntity<Map<String, Object>> saveFormSummaryVersion(
            @RequestParam String month,
            @Valid @RequestBody SaveFormSummaryVersionRequest request,
            @AuthenticationPrincipal JwtUserPrincipal principal) {

        log.info("POST /api/sales-forecast/form-summary/save-version - user={}, month={}", principal.getUserId(), month);

        if (month == null || month.isEmpty()) {
            throw new IllegalArgumentException("Missing required parameter: month");
        }

        int versionNo = formSummaryService.saveFormSummaryVersion(month, request, principal.getUserId());
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("version_no", versionNo));
    }

    @PostMapping("/copy-version")
    @PreAuthorize("hasAuthority('sales_forecast.update_after_closed')")
    public ResponseEntity<CopyVersionResponse> copyLatestToNewVersion(
            @RequestParam String month,
            @RequestParam String channel,
            @AuthenticationPrincipal JwtUserPrincipal principal) {

        log.info("POST /api/sales-forecast/copy-version - user={}, month={}, channel={}",
                principal.getUserId(), month, channel);

        if (month == null || month.isEmpty() || channel == null || channel.isEmpty()) {
            throw new IllegalArgumentException("Missing month or channel");
        }

        CopyVersionResponse response = forecastService.copyLatestToNewVersion(
                month, channel, principal.getUserId(), principal.getRoleCode());
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @PutMapping("/versions/reason")
    @PreAuthorize("hasAuthority('sales_forecast.update_after_closed')")
    public ResponseEntity<Void> saveVersionReason(
            @RequestParam String month,
            @RequestParam String channel,
            @RequestParam String version,
            @Valid @RequestBody SaveVersionReasonRequest request,
            @AuthenticationPrincipal JwtUserPrincipal principal) {

        log.info("PUT /api/sales-forecast/versions/reason - user={}, version={}", principal.getUserId(), version);

        if (month == null || month.isEmpty() || channel == null || channel.isEmpty() || version == null || version.isEmpty()) {
            throw new IllegalArgumentException("Missing month, channel or version");
        }

        forecastService.saveVersionReason(month, channel, version, request.getChangeReason());
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/versions")
    @PreAuthorize("hasAuthority('sales_forecast.update_after_closed')")
    public ResponseEntity<Void> deleteVersion(
            @RequestParam String month,
            @RequestParam String channel,
            @RequestParam String version,
            @AuthenticationPrincipal JwtUserPrincipal principal) {

        log.info("DELETE /api/sales-forecast/versions - user={}, version={}", principal.getUserId(), version);

        if (month == null || month.isEmpty() || channel == null || channel.isEmpty() || version == null || version.isEmpty()) {
            throw new IllegalArgumentException("Missing month, channel or version");
        }

        forecastService.deleteVersion(month, channel, version, principal.getUserId(), principal.getRoleCode());
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/versions/diff")
    @PreAuthorize("hasAnyAuthority('sales_forecast.view', 'sales_forecast.view_own')")
    public ResponseEntity<List<VersionDiffItemDTO>> getVersionDiff(
            @RequestParam String month,
            @RequestParam String channel,
            @RequestParam String version,
            @AuthenticationPrincipal JwtUserPrincipal principal,
            Authentication authentication) {

        log.info("GET /api/sales-forecast/versions/diff - user={}, version={}", principal.getUserId(), version);

        if (month == null || month.isEmpty() || channel == null || channel.isEmpty() || version == null || version.isEmpty()) {
            throw new IllegalArgumentException("Missing month, channel or version");
        }

        Set<String> authorities = authentication.getAuthorities().stream()
                .map(GrantedAuthority::getAuthority)
                .collect(Collectors.toSet());
        List<VersionDiffItemDTO> diff = forecastService.getVersionDiff(
                month, channel, version, principal.getUserId(), authorities);
        return ResponseEntity.ok(diff);
    }

    @GetMapping("/versions")
    @PreAuthorize("hasAnyAuthority('sales_forecast.view', 'sales_forecast.view_own')")
    public ResponseEntity<List<VersionInfo>> queryVersions(
            @RequestParam String month,
            @RequestParam String channel,
            @AuthenticationPrincipal JwtUserPrincipal principal,
            Authentication authentication) {

        log.info("GET /api/sales-forecast/versions - user={}, month={}, channel={}",
                principal.getUserId(), month, channel);

        // Validate required parameters
        if (month == null || month.isEmpty()) {
            throw new IllegalArgumentException("Missing required parameter: month");
        }
        if (channel == null || channel.isEmpty()) {
            throw new IllegalArgumentException("Missing required parameter: channel");
        }

        // Extract authorities
        Set<String> authorities = authentication.getAuthorities().stream()
                .map(GrantedAuthority::getAuthority)
                .collect(Collectors.toSet());

        List<VersionInfo> versions = forecastService.queryVersions(
                month, channel, principal.getUserId(), authorities);

        return ResponseEntity.ok(versions);
    }

    @GetMapping("/integration")
    @PreAuthorize("hasAuthority('sales_forecast.view')")
    public ResponseEntity<List<IntegrationRowDTO>> queryIntegration(
            @RequestParam String month,
            @RequestParam(required = false) String version,
            @AuthenticationPrincipal JwtUserPrincipal principal) {

        log.info("GET /api/sales-forecast/integration - user={}, month={}, version={}",
                principal.getUserId(), month, version);

        // Validate required parameters
        if (month == null || month.isEmpty()) {
            throw new IllegalArgumentException("Missing required parameter: month");
        }

        List<IntegrationRowDTO> result = integrationService.queryIntegration(month, version);

        return ResponseEntity.ok(result);
    }

    @PostMapping
    @PreAuthorize("hasAuthority('sales_forecast.create')")
    public ResponseEntity<ForecastResponse> createForecast(
            @Valid @RequestBody CreateForecastRequest request,
            @AuthenticationPrincipal JwtUserPrincipal principal,
            Authentication authentication) {

        log.info("POST /api/sales-forecast - user={}, month={}, channel={}, productCode={}",
                principal.getUserId(), request.getMonth(), request.getChannel(), request.getProductCode());

        Set<String> authorities = authentication.getAuthorities().stream()
                .map(GrantedAuthority::getAuthority)
                .collect(Collectors.toSet());
        ForecastResponse response = forecastService.createForecast(
                request, principal.getUserId(), principal.getRoleCode(), authorities);

        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('sales_forecast.edit')")
    public ResponseEntity<ForecastResponse> updateForecast(
            @PathVariable Integer id,
            @Valid @RequestBody UpdateForecastRequest request,
            @AuthenticationPrincipal JwtUserPrincipal principal,
            Authentication authentication) {

        log.info("PUT /api/sales-forecast/{} - user={}, quantity={}",
                id, principal.getUserId(), request.getQuantity());

        Set<String> authorities = authentication.getAuthorities().stream()
                .map(GrantedAuthority::getAuthority)
                .collect(Collectors.toSet());
        ForecastResponse response = forecastService.updateForecast(
                id, request, principal.getUserId(), principal.getRoleCode(), authorities);

        return ResponseEntity.ok(response);
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("hasAuthority('sales_forecast.delete')")
    public ResponseEntity<Void> deleteForecast(
            @PathVariable Integer id,
            @AuthenticationPrincipal JwtUserPrincipal principal) {

        log.info("DELETE /api/sales-forecast/{} - user={}", id, principal.getUserId());

        forecastService.deleteForecast(id, principal.getUserId(), principal.getRoleCode());

        return ResponseEntity.noContent().build();
    }

    @ExceptionHandler(SalesForecastService.DuplicateEntryException.class)
    public ResponseEntity<Map<String, Object>> handleDuplicateEntry(
            SalesForecastService.DuplicateEntryException ex, HttpServletRequest request) {
        return buildErrorResponse(HttpStatus.CONFLICT, "Duplicate entry",
                ex.getMessage(), request.getRequestURI());
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<Map<String, Object>> handleIllegalArgument(
            IllegalArgumentException ex, HttpServletRequest request) {
        return buildErrorResponse(HttpStatus.BAD_REQUEST, "Bad Request",
                ex.getMessage(), request.getRequestURI());
    }

    @ExceptionHandler(ResourceNotFoundException.class)
    public ResponseEntity<Map<String, Object>> handleNotFound(
            ResourceNotFoundException ex, HttpServletRequest request) {
        return buildErrorResponse(HttpStatus.NOT_FOUND, "Not Found",
                ex.getMessage(), request.getRequestURI());
    }

    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<Map<String, Object>> handleAccessDenied(
            AccessDeniedException ex, HttpServletRequest request) {
        return buildErrorResponse(HttpStatus.FORBIDDEN, "Forbidden",
                ex.getMessage(), request.getRequestURI());
    }

    private ResponseEntity<Map<String, Object>> buildErrorResponse(
            HttpStatus status, String error, String message, String path) {
        return ResponseEntity.status(status).body(Map.of(
                "timestamp", LocalDateTime.now().toString(),
                "status", status.value(),
                "error", error,
                "message", message,
                "path", path
        ));
    }
}
