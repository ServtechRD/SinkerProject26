package com.sinker.app.entity;

import java.time.LocalDateTime;

/** 可寫入業務備註的實體（SalesForecast、GiftSalesForecast），供 RemarkWriter 套用填寫人與時間規則 */
public interface RemarkTarget {
    String getRemark();
    void setRemark(String remark);
    void setRemarkBy(Long remarkBy);
    void setRemarkAt(LocalDateTime remarkAt);
}
