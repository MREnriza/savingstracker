package com.savings.tracker.web;

import com.savings.tracker.domain.EntryType;
import com.savings.tracker.web.dto.EntryRequest;
import jakarta.validation.Valid;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.resource.NoResourceFoundException;

import java.util.Map;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Verifies that {@link ApiExceptionHandler} maps malformed JSON, invalid dates
 * and bad query parameter values to HTTP 400 with the documented error shape,
 * instead of letting them reach the catch-all 500 handler.
 */
class ApiExceptionHandlerTest {

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.standaloneSetup(new SampleController())
                .setControllerAdvice(new ApiExceptionHandler())
                .build();
    }

    /** An unparseable date inside an otherwise valid JSON body returns 400. */
    @Test
    void invalidDateInBodyReturnsBadRequest() throws Exception {
        mockMvc.perform(post("/sample")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"date\":\"not-a-date\",\"type\":\"INCOME\",\"amount\":10,\"currency\":\"EUR\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400))
                .andExpect(jsonPath("$.message").value("Malformed request body"));
    }

    /** Syntactically broken JSON returns 400. */
    @Test
    void malformedJsonReturnsBadRequest() throws Exception {
        mockMvc.perform(post("/sample")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{not json"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400));
    }

    /** Known enum values still deserialise normally. */
    @Test
    void validBodySucceeds() throws Exception {
        mockMvc.perform(post("/sample")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"date\":\"2025-01-15\",\"type\":\"EXPENSE\",\"category\":\"RENT\",\"amount\":10,\"currency\":\"EUR\"}"))
                .andExpect(status().isOk());
    }

    /** An unknown enum value in a query parameter returns 400. */
    @Test
    void invalidQueryParameterReturnsBadRequest() throws Exception {
        mockMvc.perform(get("/sample").param("type", "BOGUS"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400))
                .andExpect(jsonPath("$.message").value("Invalid value for parameter 'type'"));
    }

    /** An unparseable date query parameter returns 400. */
    @Test
    void invalidDateQueryParameterReturnsBadRequest() throws Exception {
        mockMvc.perform(get("/sample/date").param("from", "yesterday"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400))
                .andExpect(jsonPath("$.message").value("Invalid value for parameter 'from'"));
    }

    /** Unknown static resources return 404 instead of the catch-all 500. */
    @Test
    void missingStaticResourceReturnsNotFound() throws Exception {
        mockMvc.perform(get("/sample/missing"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.status").value(404))
                .andExpect(jsonPath("$.message").value("Resource not found"));
    }

    /** Minimal controller exercising body binding and typed query parameters. */
    @RestController
    static class SampleController {

        @GetMapping("/sample/missing")
        public Map<String, Object> missing() throws NoResourceFoundException {
            throw new NoResourceFoundException(HttpMethod.GET, "favicon.ico");
        }

        @PostMapping("/sample")
        public Map<String, Object> create(@Valid @RequestBody EntryRequest request) {
            return Map.of("ok", true);
        }

        @GetMapping("/sample")
        public Map<String, Object> list(@RequestParam EntryType type) {
            return Map.of("type", type.name());
        }

        @GetMapping("/sample/date")
        public Map<String, Object> byDate(@RequestParam java.time.LocalDate from) {
            return Map.of("from", from.toString());
        }
    }
}
