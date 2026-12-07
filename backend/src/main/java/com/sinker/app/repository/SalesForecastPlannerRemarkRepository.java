package com.sinker.app.repository;

import com.sinker.app.entity.SalesForecastPlannerRemark;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface SalesForecastPlannerRemarkRepository extends JpaRepository<SalesForecastPlannerRemark, Integer> {

    List<SalesForecastPlannerRemark> findByMonthAndVersionNo(String month, Integer versionNo);
}
