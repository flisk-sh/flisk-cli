// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { LOCAL_FRONTEND_CORS_REASON, LOCAL_FRONTEND_ORIGIN_PATTERN, } from "../utils/generated-cors.js";
/**
 * Blood (https://github.com/anomalyco/blood) is compiled into the image and has no reload process, so the dev command is
 * what `--local` runs and what a developer would run by hand. `blood run` does not write the lock file a new service lacks,
 * so the command locks first. Tilt rebuilds the image when a watched file changes.
 */
export const BLOOD_DEV_COMMAND = "blood pkg lock && blood run";
export const bloodBackendProvider = {
    id: "blood",
    label: "Blood (http)",
    devCommand: BLOOD_DEV_COMMAND,
    watch: ["**/*.blood", "package.lock"],
    gitignore: [".blood/", "/app"],
    // One command: `flisk create` runs what stands before the `#` without a shell, so `&&` would reach Blood as an argument.
    installHint: "blood pkg lock   # optional, then `blood test`: Docker builds the image for you",
    createFiles(name) {
        return [
            {
                filename: "package.blood",
                content: `Package {
    name: "app"
    version: "0.1.0"
    entry: "app.main"
    deps: [
        Dep { name: "http", source: .Blood, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
    ]
    grants: [
        Grant { via: ["http", "schedule"], source: .Blood, caps: [.Clock] }
        Grant { via: ["http", "tls"], source: .Blood, caps: [.Fs] }
        Grant { via: ["http", "tls.io"], source: .Blood, caps: [.Fs, .Net] }
    ]
}
`,
                description: "Generating package.blood",
                emoji: "📦",
            },
            {
                filename: "main.blood",
                content: `/// The API service. Flisk reaches it through Traefik and checks GET /health.
namespace app

priv const SERVICE: str = "${name}"
priv const DEFAULT_PORT: u16 = 3000
priv const ROUTE_ROOT: u32 = 0
priv const ROUTE_HEALTH: u32 = 1

@derive(std.Json)
priv struct Health {
    status: str
    service: str
}

@derive(std.Json)
priv struct Info {
    service: str
    version: str
    endpoints: Vec<str>
}

// ${LOCAL_FRONTEND_CORS_REASON}
// The rule is ${LOCAL_FRONTEND_ORIGIN_PATTERN}, written out below.
priv fn is_local_frontend(origin: str) -> bool {
    let rest = if origin.starts_with("http://") {
        origin[7..origin.len()].clone()
    } else if origin.starts_with("https://") {
        origin[8..origin.len()].clone()
    } else {
        return false
    }
    let parts = rest.split(":")
    if parts.len() > 2 {
        return false
    }
    if parts.len() == 2 && !all_digits(parts.get_cloned(1) ?? "") {
        return false
    }
    let labels = (parts.get_cloned(0) ?? "").split(".")
    if labels.len() < 2 || (labels.get_cloned(labels.len() - 1) ?? "") != "localhost" {
        return false
    }
    for i in 0..labels.len() - 1 {
        if !is_label(labels.get_cloned(i) ?? "") {
            return false
        }
    }
    true
}

priv fn all_digits(s: str) -> bool {
    for i in 0..s.len() {
        let b = s.byte(i)
        if b < '0' || b > '9' {
            return false
        }
    }
    !s.is_empty()
}

priv fn is_label(s: str) -> bool {
    for i in 0..s.len() {
        let b = s.byte(i)
        if !((b >= 'a' && b <= 'z') || (b >= '0' && b <= '9') || b == '-') {
            return false
        }
    }
    !s.is_empty()
}

priv fn parse_port(value: str) -> u16 {
    let port = std.num.parse_u16(value) ?? DEFAULT_PORT
    if port == 0 { DEFAULT_PORT } else { port }
}

priv layer Api: http.App {
    fn routes(mut b: http.RouterBuilder) fails { http.RouteConflict } {
        b.add(http.Method.Get, "/", ROUTE_ROOT)?
        // Health check: Flisk uses this endpoint to check service health
        b.add(http.Method.Get, "/health", ROUTE_HEALTH)?
    }

    fn handle(mut req: http.Request) -> http.Response {
        if http.unmatched_response(req) is .Some(res) {
            return res
        }
        if req.route_id() == ROUTE_HEALTH {
            http.Response.json(200, Health { status: "ok", service: SERVICE })
        } else {
            http.Response.json(200, Info { service: SERVICE, version: "1.0.0", endpoints: ["/health"] })
        }
    }
}

priv layer LocalCors: http.App needs { http.App } {
    fn routes(mut b: http.RouterBuilder) fails { http.RouteConflict } {
        http.App.routes(mut b)?
    }

    fn handle(mut req: http.Request) -> http.Response {
        let origin: str = req.header("Origin") ?? ""
        if !is_local_frontend(origin) {
            return http.App.handle(mut req)
        }
        let config = http.CorsConfig { allow_origins: [origin], allow_headers: "Authorization, Content-Type" }
        if http.cors_preflight(req.wire(), req.rx.view_of(), config) is .Some(preflight) {
            return preflight
        }
        let res = http.App.handle(mut req)
        http.apply_cors(req.wire(), req.rx.view_of(), mut res, config)
        res
    }
}

pub fn main() needs { std.sys.Env, std.sys.Net, std.sys.Poll, std.sys.Clock, std.sys.Stdio } fails { std.sys.IoError, http.RouteConflict } {
    let port = parse_port(std.sys.Env.var_non_empty("PORT") ?? "")
    std.sys.Stdio.eprintln("$SERVICE listening on 0.0.0.0:$port")
    provide { Api, LocalCors } {
        // Every interface, not only loopback: Traefik calls from another container.
        http.serve_with(port, http.ServeOptions { addr: http.ANY_ADDR }, |_ms: u64| -> http.TickAction { http.TickAction.Continue })?
    }
}

test "only local frontends pass CORS" {
    assert is_local_frontend("http://app.shop.localhost")
    assert is_local_frontend("https://app.shop.localhost:8443")
    assert !is_local_frontend("http://localhost")
    assert !is_local_frontend("http://evil.example.com")
    assert !is_local_frontend("http://app.localhost.evil.com")
    assert !is_local_frontend("http://app.shop.localhost:80:80")
}

test "a bad PORT falls back to 3000" {
    assert parse_port("") == 3000
    assert parse_port("abc") == 3000
    assert parse_port("70000") == 3000
    assert parse_port("0") == 3000
    assert parse_port("3001") == 3001
}

test "health reports ok" {
    provide { Api } {
        let res = http.call(http.Method.Get, "/health", "", "")
        assert res.status == 200
    }
}
`,
                description: "Generating backend source and smoke test",
                emoji: "💻",
            },
        ];
    },
};
