package com.sinker.app.service;

import com.sinker.app.entity.RemarkTarget;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.Objects;

/**
 * 業務備註寫入規則（v4 R1）：記錄填寫人與時間。
 * 更新時 null 不變更、空白清除、文字相同不動填寫人與時間。
 */
@Component
public class RemarkWriter {

    private final Clock clock;

    public RemarkWriter(Clock clock) {
        this.clock = clock;
    }

    public void onCreate(RemarkTarget target, String remark, Long userId) {
        String text = normalize(remark);
        target.setRemark(text);
        target.setRemarkBy(text == null ? null : userId);
        target.setRemarkAt(text == null ? null : LocalDateTime.now(clock));
    }

    public void onUpdate(RemarkTarget target, String remark, Long userId) {
        if (remark == null) {
            return;
        }
        String text = normalize(remark);
        if (Objects.equals(text, normalize(target.getRemark()))) {
            return;
        }
        onCreate(target, text, userId);
    }

    private static String normalize(String remark) {
        if (remark == null) return null;
        // 換行一律轉成分號，表格內單行顯示（手動輸入與上傳共用）
        String t = remark.trim().replaceAll("\\R", ";");
        return t.isEmpty() ? null : t;
    }
}
