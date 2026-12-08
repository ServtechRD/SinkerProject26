package com.sinker.app.controller;

import com.sinker.app.dto.forecast.CreatePeriodRequest;
import com.sinker.app.dto.forecast.EndPeriodReopenRequest;
import com.sinker.app.dto.forecast.FormDetailResponse;
import com.sinker.app.dto.forecast.FormLogDTO;
import com.sinker.app.dto.forecast.PeriodOptionDTO;
import com.sinker.app.dto.forecast.PeriodResponse;
import com.sinker.app.dto.forecast.ReopenRequest;
import com.sinker.app.dto.forecast.UpdatePeriodRequest;
import com.sinker.app.exception.ResourceNotFoundException;
import com.sinker.app.security.JwtUserPrincipal;
import com.sinker.app.service.ForecastPeriodResolver;
import com.sinker.app.service.ForecastPeriodService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/sales-forecast/period")
public class ForecastPeriodController {

    private final ForecastPeriodService service;
    private final ForecastPeriodResolver resolver;

    public ForecastPeriodController(ForecastPeriodService service, ForecastPeriodResolver resolver) {
        this.resolver = resolver;
        this.service = service;
    }

    @GetMapping("/options")
    @PreAuthorize("hasAnyAuthority('sales_forecast.view', 'sales_forecast.view_own', 'sales_forecast.upload')")
    public ResponseEntity<List<PeriodOptionDTO>> options() {
        return ResponseEntity.ok(resolver.options());
    }

    @PostMapping
    @PreAuthorize("hasAuthority('sales_forecast_config.edit')")
    public ResponseEntity<PeriodResponse> create(@Valid @RequestBody CreatePeriodRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(service.create(request));
    }

    @GetMapping
    @PreAuthorize("hasAuthority('sales_forecast_config.view')")
    public ResponseEntity<List<PeriodResponse>> list() {
        return ResponseEntity.ok(service.listAll());
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('sales_forecast_config.edit')")
    public ResponseEntity<PeriodResponse> update(
            @PathVariable Integer id,
            @Valid @RequestBody UpdatePeriodRequest request,
            @AuthenticationPrincipal JwtUserPrincipal principal) {
        return ResponseEntity.ok(service.update(id, request, principal.getUserId()));
    }

    @PostMapping("/{id}/reopen")
    @PreAuthorize("hasAuthority('sales_forecast_config.reopen')")
    public ResponseEntity<Void> reopen(
            @PathVariable Integer id,
            @Valid @RequestBody ReopenRequest request,
            @AuthenticationPrincipal JwtUserPrincipal principal) {
        service.reopen(id, request, principal.getUserId());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/{id}/reopen/end")
    @PreAuthorize("hasAuthority('sales_forecast_config.reopen')")
    public ResponseEntity<Void> endReopen(
            @PathVariable Integer id,
            @Valid @RequestBody EndPeriodReopenRequest request,
            @AuthenticationPrincipal JwtUserPrincipal principal) {
        service.endReopen(id, request.getChannel(), principal.getUserId());
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/{id}/detail")
    @PreAuthorize("hasAuthority('sales_forecast_config.view')")
    public ResponseEntity<FormDetailResponse> detail(@PathVariable Integer id) {
        return ResponseEntity.ok(service.detail(id));
    }

    @GetMapping("/{id}/logs")
    @PreAuthorize("hasAuthority('sales_forecast_config.view')")
    public ResponseEntity<List<FormLogDTO>> logs(@PathVariable Integer id) {
        return ResponseEntity.ok(service.logs(id));
    }

    @ExceptionHandler(ResourceNotFoundException.class)
    public ResponseEntity<Map<String, Object>> handleNotFound(ResourceNotFoundException ex, HttpServletRequest request) {
        return error(HttpStatus.NOT_FOUND, "Not Found", ex.getMessage(), request.getRequestURI());
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<Map<String, Object>> handleIllegalArgument(IllegalArgumentException ex, HttpServletRequest request) {
        return error(HttpStatus.BAD_REQUEST, "Bad Request", ex.getMessage(), request.getRequestURI());
    }

    private ResponseEntity<Map<String, Object>> error(HttpStatus status, String err, String message, String path) {
        return ResponseEntity.status(status).body(Map.of(
                "timestamp", LocalDateTime.now().toString(),
                "status", status.value(),
                "error", err,
                "message", message,
                "path", path));
    }
}
