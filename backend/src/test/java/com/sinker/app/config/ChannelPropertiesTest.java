package com.sinker.app.config;

import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class ChannelPropertiesTest {

    @Test
    void validList_keepsOrderAndIsImmutable() {
        ChannelProperties p = new ChannelProperties(List.of("經銷", "康達盛通"));
        assertEquals(List.of("經銷", "康達盛通"), p.channels());
        assertThrows(UnsupportedOperationException.class, () -> p.channels().add("x"));
        assertTrue(p.isValid("經銷"));
        assertFalse(p.isValid("家樂福"));
        assertFalse(p.isValid(null));
    }

    @Test
    void emptyOrNull_throws() {
        assertThrows(IllegalStateException.class, () -> new ChannelProperties(List.of()));
        assertThrows(IllegalStateException.class, () -> new ChannelProperties(null));
    }

    @Test
    void duplicate_throws() {
        IllegalStateException ex = assertThrows(IllegalStateException.class,
                () -> new ChannelProperties(List.of("經銷", "經銷")));
        assertTrue(ex.getMessage().contains("經銷"));
    }

    @Test
    void blankName_throws() {
        assertThrows(IllegalStateException.class, () -> new ChannelProperties(List.of("經銷", " ")));
        assertThrows(IllegalStateException.class, () -> new ChannelProperties(Arrays.asList("經銷", null)));
    }
}
