package com.sinker.app.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * 通路清單（v4 R3）：唯一來源為 application.yml 的 app.channels，順序即顯示順序。
 * 清單為空、重複或有空白名稱時啟動失敗，避免設定寫錯仍上線。
 */
@ConfigurationProperties(prefix = "app")
public record ChannelProperties(List<String> channels) {

    public ChannelProperties {
        if (channels == null || channels.isEmpty()) {
            throw new IllegalStateException("app.channels 不可為空");
        }
        Set<String> seen = new HashSet<>();
        for (String c : channels) {
            if (c == null || c.isBlank()) {
                throw new IllegalStateException("app.channels 不可有空白名稱");
            }
            if (!seen.add(c)) {
                throw new IllegalStateException("app.channels 名稱重複：" + c);
            }
        }
        channels = List.copyOf(channels);
    }

    public boolean isValid(String channel) {
        return channel != null && channels.contains(channel);
    }
}
