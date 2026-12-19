package com.savings.tracker.web;

import com.savings.tracker.service.SyncService;
import com.savings.tracker.web.dto.SyncResponse;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.time.Instant;
import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Checks the optional shared-secret protection of {@code POST /api/sync}.
 */
class SyncControllerTest {

    private SyncService syncService;

    @BeforeEach
    void setUp() {
        syncService = mock(SyncService.class);
        when(syncService.sync(any())).thenReturn(new SyncResponse(List.of(), Instant.now(), 0, 0));
    }

    private MockMvc mvc(String token) {
        return MockMvcBuilders.standaloneSetup(new SyncController(syncService, token)).build();
    }

    @Test
    void rejectsMissingOrWrongToken() throws Exception {
        MockMvc mockMvc = mvc("secret");
        mockMvc.perform(post("/api/sync").contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/sync").header("X-Sync-Token", "wrong")
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void acceptsTheCorrectToken() throws Exception {
        mvc("secret").perform(post("/api/sync").header("X-Sync-Token", "secret")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"entries\":[]}"))
                .andExpect(status().isOk());
    }

    @Test
    void tokenCheckIsDisabledWhenNotConfigured() throws Exception {
        mvc("").perform(post("/api/sync").contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isOk());
    }
}
