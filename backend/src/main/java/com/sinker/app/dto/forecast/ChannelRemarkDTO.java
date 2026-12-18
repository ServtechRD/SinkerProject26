package com.sinker.app.dto.forecast;

import com.fasterxml.jackson.annotation.JsonProperty;

import java.time.LocalDateTime;

/**
 * 單一通路的列備註：標示來源通路與月份（YYYYMM），供彙總表顯示 [通路/YYYY年M月(/禮品)] 備註。
 * author／at 為業務備註的填寫人姓名與時間。
 */
public class ChannelRemarkDTO {

    @JsonProperty("channel")
    private String channel;
    @JsonProperty("month")
    private String month;
    @JsonProperty("text")
    private String text;
    @JsonProperty("author")
    private String author;
    @JsonProperty("at")
    private LocalDateTime at;
    // 是否來自禮品銷售預測上傳
    @JsonProperty("gift")
    private boolean gift;

    public ChannelRemarkDTO() {}

    public ChannelRemarkDTO(String channel, String month, String text, String author, LocalDateTime at) {
        this(channel, month, text);
        this.author = author;
        this.at = at;
    }

    public ChannelRemarkDTO(String channel, String month, String text, String author, LocalDateTime at, boolean gift) {
        this(channel, month, text, author, at);
        this.gift = gift;
    }

    public ChannelRemarkDTO(String channel, String month, String text) {
        this.channel = channel;
        this.month = month;
        this.text = text;
    }

    public String getChannel() { return channel; }
    public void setChannel(String channel) { this.channel = channel; }

    public String getMonth() { return month; }
    public void setMonth(String month) { this.month = month; }

    public String getText() { return text; }
    public void setText(String text) { this.text = text; }

    public String getAuthor() { return author; }
    public void setAuthor(String author) { this.author = author; }

    public LocalDateTime getAt() { return at; }
    public void setAt(LocalDateTime at) { this.at = at; }

    public boolean isGift() { return gift; }
    public void setGift(boolean gift) { this.gift = gift; }
}
