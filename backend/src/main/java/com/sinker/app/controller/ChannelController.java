package com.sinker.app.controller;

import com.sinker.app.config.ChannelProperties;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/channels")
public class ChannelController {

    private final ChannelProperties channelProperties;

    public ChannelController(ChannelProperties channelProperties) {
        this.channelProperties = channelProperties;
    }

    @GetMapping
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<List<String>> listChannels() {
        return ResponseEntity.ok(channelProperties.channels());
    }
}
