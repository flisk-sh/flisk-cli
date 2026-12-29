// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import type { BackendLanguageFile } from "./types.js";

/** Compiles and runs the worker in one Maven command, for a developer and for `--local`. */
export const JAVA_WORKER_DEV_COMMAND = "mvn compile exec:java";

export const JUNIT_VERSION = "6.1.3";

/**
 * A worker serves no HTTP, so it needs no web framework: one class with a loop, as the Bun worker is. It builds the same
 * `target/app.jar` as a Java backend, so the engine's one Java image (and its reload on save) serves it too.
 */
export function createJavaWorkerFiles(name: string, javaRelease: string): BackendLanguageFile[] {
  return [
    {
      filename: "pom.xml",
      content: `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>

  <groupId>app</groupId>
  <artifactId>${name}</artifactId>
  <version>1.0.0</version>

  <properties>
    <maven.compiler.release>${javaRelease}</maven.compiler.release>
    <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
    <exec.mainClass>app.Worker</exec.mainClass>
  </properties>

  <dependencies>
    <dependency>
      <groupId>org.junit.jupiter</groupId>
      <artifactId>junit-jupiter</artifactId>
      <version>${JUNIT_VERSION}</version>
      <scope>test</scope>
    </dependency>
  </dependencies>

  <build>
    <!-- The image copies the JAR by this fixed name: target/app.jar. -->
    <finalName>app</finalName>
    <plugins>
      <plugin>
        <groupId>org.apache.maven.plugins</groupId>
        <artifactId>maven-surefire-plugin</artifactId>
        <version>3.5.4</version>
      </plugin>
      <plugin>
        <groupId>org.apache.maven.plugins</groupId>
        <artifactId>maven-jar-plugin</artifactId>
        <version>3.5.1</version>
        <configuration>
          <archive>
            <manifest>
              <mainClass>\${exec.mainClass}</mainClass>
            </manifest>
          </archive>
        </configuration>
      </plugin>
      <plugin>
        <groupId>org.codehaus.mojo</groupId>
        <artifactId>exec-maven-plugin</artifactId>
        <version>3.6.3</version>
      </plugin>
    </plugins>
  </build>
</project>
`,
      description: "Generating pom.xml",
      emoji: "📦",
    },
    {
      filename: "src/main/java/app/Worker.java",
      content: `package app;

import java.util.List;

public class Worker {

    record Job(String id, String type) {}

    private static final long POLL_MILLIS = pollInterval(System.getenv("WORKER_POLL_INTERVAL"));

    private static boolean demoJobSent;

    public static void main(String[] args) throws InterruptedException {
        System.out.println("${name} worker started");
        while (true) {
            var jobs = fetchJobs();
            if (jobs.isEmpty()) {
                Thread.sleep(POLL_MILLIS);
                continue;
            }
            for (var job : jobs) {
                try {
                    process(job);
                } catch (RuntimeException error) {
                    System.err.println("Job " + job.id() + " failed: " + error);
                }
            }
        }
    }

    static long pollInterval(String configured) {
        try {
            long value = Long.parseLong(configured);
            return value > 0 ? value : 5000;
        } catch (NumberFormatException e) {
            return 5000;
        }
    }

    // Connect to your queue here. Until you do, one demo job runs the loop end to end; remove it with the queue.
    static List<Job> fetchJobs() {
        if (demoJobSent) {
            return List.of();
        }
        demoJobSent = true;
        return List.of(new Job("demo-1", "demo"));
    }

    static void process(Job job) {
        // Add your job logic here.
        System.out.println("Job completed: " + job.id());
    }
}
`,
      description: "Generating worker source",
      emoji: "💻",
    },
    {
      filename: "src/test/java/app/WorkerTest.java",
      content: `package app;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.api.Test;

class WorkerTest {

    @Test
    void fallsBackToFiveSecondsWhenPollIntervalIsMissingOrInvalid() {
        assertEquals(5000, Worker.pollInterval(null));
        for (String invalid : new String[]{"", "5s", "0", "-1", "1.5", "9223372036854775808"}) {
            assertEquals(5000, Worker.pollInterval(invalid));
        }
    }

    @Test
    void acceptsPositivePollIntervals() {
        assertEquals(1, Worker.pollInterval("1"));
        assertEquals(1000, Worker.pollInterval("1000"));
    }

    @Test
    void handsOutTheDemoJobOnce() {
        assertEquals(1, Worker.fetchJobs().size());
        assertEquals(0, Worker.fetchJobs().size());
    }
}
`,
      description: "Generating smoke test",
      emoji: "🧪",
    },
  ];
}
