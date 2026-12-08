package com.sinker.app.repository;

import com.sinker.app.entity.SalesForecastPeriod;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.LocalDateTime;
import java.util.List;

public interface SalesForecastPeriodRepository extends JpaRepository<SalesForecastPeriod, Integer> {

    boolean existsByName(String name);

    List<SalesForecastPeriod> findAllByOrderByStartMonthDesc();

    List<SalesForecastPeriod> findByIsClosedFalseAndAutoCloseAtLessThanEqual(LocalDateTime now);
}
