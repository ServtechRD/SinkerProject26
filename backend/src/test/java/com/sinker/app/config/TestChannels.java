package com.sinker.app.config;

import java.util.List;

/** 測試共用的 14 個通路（與 application.yml 的 app.channels 一致） */
public final class TestChannels {

    public static final List<String> NAMES = List.of(
            "經銷", "康達盛通", "愛買", "楓康", "美廉社", "康是美", "全聯",
            "大全聯", "電商", "7-11", "全家", "萊爾富", "OK便利", "好市多");

    public static final ChannelProperties PROPS = new ChannelProperties(NAMES);

    private TestChannels() {
    }
}
