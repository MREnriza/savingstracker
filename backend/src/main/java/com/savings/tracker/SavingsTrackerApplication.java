package com.savings.tracker;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/**
 * Entry point of the Savings Tracker backend.
 *
 * <p>Spring Boot wires the REST controllers, services and the H2-backed JPA
 * repository. In the packaged jar the React frontend is served from
 * {@code src/main/resources/static}.
 */
@SpringBootApplication
public class SavingsTrackerApplication {

    /**
     * Boots the Spring application context and the embedded Tomcat server.
     *
     * @param args optional Spring Boot command-line arguments
     */
    public static void main(String[] args) {
        SpringApplication.run(SavingsTrackerApplication.class, args);
    }
}
