"""Write Grafana dashboards from metrics emitted by @voice-agent/monitoring."""
import json
from pathlib import Path

ROOT = Path(__file__).parent / "grafana" / "dashboards"
ROOT.mkdir(parents=True, exist_ok=True)


def panel(number, title, query, unit="short", description=""):
    return {
        "id": number,
        "type": "timeseries",
        "title": title,
        "description": description,
        "datasource": {"type": "prometheus", "uid": "prometheus"},
        "targets": [{"refId": "A", "expr": query, "legendFormat": "{{stage}} {{provider}} {{model}}"}],
        "fieldConfig": {"defaults": {"unit": unit}, "overrides": []},
        "options": {"legend": {"displayMode": "table", "placement": "bottom"}},
        "gridPos": {"h": 8, "w": 12, "x": (number - 1) % 2 * 12, "y": (number - 1) // 2 * 8},
    }


dashboards = {
    "voice-performance": (
        "Voice performance",
        [
            ("Agent response P50", 'histogram_quantile(0.50, sum by (le) (rate(voice_stage_duration_seconds_bucket{stage="end_of_speech_to_agent_speaking"}[$__rate_interval])))', "s"),
            ("Agent response P95", 'histogram_quantile(0.95, sum by (le) (rate(voice_stage_duration_seconds_bucket{stage="end_of_speech_to_agent_speaking"}[$__rate_interval])))', "s"),
            ("Agent response P99", 'histogram_quantile(0.99, sum by (le) (rate(voice_stage_duration_seconds_bucket{stage="end_of_speech_to_agent_speaking"}[$__rate_interval])))', "s"),
            ("Pipeline stages P95", 'histogram_quantile(0.95, sum by (le, stage) (rate(voice_stage_duration_seconds_bucket[$__rate_interval])))', "s"),
        ],
    ),
    "conversation-analytics": (
        "Conversation analytics",
        [
            ("Started conversations", 'sum(increase(voice_conversation_starts_total[$__range]))', "short"),
            ("Active conversations", 'sum(voice_active_conversations)', "short"),
            ("Conversation outcomes", 'sum by (outcome) (increase(voice_conversations_total[$__rate_interval]))', "short"),
            ("Completion rate", 'sum(rate(voice_conversations_total{outcome="completed"}[$__rate_interval])) / clamp_min(sum(rate(voice_conversations_total[$__rate_interval])), 0.000001)', "percentunit"),
            ("Duration P95", 'histogram_quantile(0.95, sum by (le) (rate(voice_conversation_duration_seconds_bucket[$__rate_interval])))', "s"),
            ("Turn outcomes", 'sum by (outcome) (increase(voice_turns_total[$__rate_interval]))', "short"),
        ],
    ),
    "worker-health": (
        "Worker health",
        [
            ("Connected workers", 'sum(voice_orchestrator_connected_workers)', "short"),
            ("Worker sessions", 'sum(voice_worker_active_sessions)', "short"),
            ("Worker capacity", 'sum(voice_worker_capacity)', "short"),
            ("Assignment P95", 'histogram_quantile(0.95, sum by (le) (rate(voice_job_assignment_seconds_bucket[$__rate_interval])))', "s"),
            ("Process CPU", 'sum by (service) (rate(voice_process_process_cpu_user_seconds_total[$__rate_interval]))', "percentunit"),
            ("Process memory", 'sum by (service) (voice_process_process_resident_memory_bytes)', "bytes"),
            ("Worker restarts", 'sum(changes(voice_process_process_start_time_seconds{service="voice-worker"}[1d]))', "short"),
            ("Database operation P95", 'histogram_quantile(0.95, sum by (le, operation) (rate(voice_database_operation_seconds_bucket[$__rate_interval])))', "s"),
        ],
    ),
    "ai-provider-performance": (
        "AI provider performance",
        [
            ("Requests by result", 'sum by (stage, result) (rate(voice_provider_requests_total[$__rate_interval]))', "reqps"),
            ("Provider success rate", 'sum by (stage) (rate(voice_provider_requests_total{result="success"}[$__rate_interval])) / clamp_min(sum by (stage) (rate(voice_provider_requests_total[$__rate_interval])), 0.000001)', "percentunit"),
            ("Provider stage P95", 'histogram_quantile(0.95, sum by (le, stage, provider) (rate(voice_stage_duration_seconds_bucket{stage=~"stt|llm_generation|tts_generation"}[$__rate_interval])))', "s"),
            ("Token usage", 'sum by (provider, model, direction) (increase(voice_provider_tokens_total[$__rate_interval]))', "short"),
            ("Tool results", 'sum by (result) (increase(voice_tool_calls_total[$__rate_interval]))', "short"),
            ("Quality events", 'sum by (event) (increase(voice_quality_events_total[$__rate_interval]))', "short"),
        ],
    ),
    "audio-quality": (
        "Audio quality",
        [
            ("Unexpected room disconnections", 'sum(increase(voice_audio_disconnections_total[$__rate_interval]))', "short"),
            ("Agent interruptions", 'sum(increase(voice_audio_interruptions_total[$__rate_interval]))', "short"),
        ],
    ),
    "cost-analytics": (
        "Cost analytics",
        [
            ("Estimated provider cost", 'sum by (stage, provider, model) (increase(voice_estimated_cost_usd_total[$__range]))', "currencyUSD"),
            ("Conversation cost P95", 'histogram_quantile(0.95, sum by (le) (rate(voice_conversation_estimated_cost_usd_bucket[$__rate_interval])))', "currencyUSD"),
            ("Daily estimated cost", 'sum(increase(voice_estimated_cost_usd_total[1d]))', "currencyUSD"),
        ],
    ),
}

for slug, (title, specs) in dashboards.items():
    payload = {
        "uid": slug,
        "title": title,
        "description": "Live metrics from voice-agent services. Empty panels mean no matching measurements have been collected.",
        "schemaVersion": 41,
        "version": 1,
        "refresh": "30s",
        "time": {"from": "now-6h", "to": "now"},
        "tags": ["voice-agent"],
        "templating": {"list": []},
        "panels": [panel(i, name, query, unit) for i, (name, query, unit) in enumerate(specs, 1)],
    }
    (ROOT / f"{slug}.json").write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")


def alert(uid, title, expression, threshold):
    return {
        "uid": uid,
        "title": title,
        "condition": "B",
        "for": "5m",
        "noDataState": "OK",
        "execErrState": "Error",
        "labels": {"service": "voice-agent", "severity": "warning"},
        "data": [
            {
                "refId": "A", "datasourceUid": "prometheus",
                "relativeTimeRange": {"from": 600, "to": 0},
                "model": {"datasource": {"type": "prometheus", "uid": "prometheus"}, "expr": expression, "refId": "A", "instant": True, "range": False},
            },
            {
                "refId": "B", "datasourceUid": "__expr__",
                "relativeTimeRange": {"from": 0, "to": 0},
                "model": {
                    "type": "classic_conditions", "refId": "B", "datasource": {"type": "__expr__", "uid": "__expr__"},
                    "conditions": [{"type": "query", "query": {"params": ["A"]}, "reducer": {"type": "last", "params": []},
                                    "evaluator": {"type": "gt", "params": [threshold]}, "operator": {"type": "and"}}],
                },
            },
        ],
    }


alerts = [
    alert("voice_latency_p95", "High response latency", 'histogram_quantile(0.95, sum by (le) (rate(voice_stage_duration_seconds_bucket{stage="end_of_speech_to_agent_speaking"}[5m])))', 3),
    alert("voice_stt_failures", "STT failures", 'sum(increase(voice_provider_requests_total{stage="stt",result="failure"}[5m]))', 5),
    alert("voice_llm_failures", "LLM failures", 'sum(increase(voice_provider_requests_total{stage="llm",result="failure"}[5m]))', 5),
    alert("voice_tts_failures", "TTS failures", 'sum(increase(voice_provider_requests_total{stage="tts",result="failure"}[5m]))', 5),
    alert("voice_worker_capacity", "Worker capacity exhausted", 'sum(voice_worker_active_sessions) / clamp_min(sum(voice_worker_capacity), 1)', 0.9),
    alert("voice_worker_down", "Worker scrape unavailable", '1 - min(up{job="voice-worker"})', 0.5),
    alert("voice_worker_disconnected", "No worker connected", '1 - clamp_max(sum(voice_orchestrator_connected_workers), 1)', 0.5),
    alert("voice_audio_disconnected", "Audio disconnections", 'sum(increase(voice_audio_disconnections_total[5m]))', 5),
    alert("voice_database_latency", "Database operation latency", 'histogram_quantile(0.95, sum by (le) (rate(voice_database_operation_seconds_bucket[5m])))', 0.5),
    alert("voice_daily_cost", "Estimated daily cost above budget", 'sum(increase(voice_estimated_cost_usd_total[1d]))', 100),
]
rules = {"apiVersion": 1, "groups": [{"orgId": 1, "name": "Voice Agent", "folder": "Voice Agent Alerts", "interval": "1m", "rules": alerts}]}
alert_path = Path(__file__).parent / "grafana" / "provisioning" / "alerting" / "rules.json"
alert_path.parent.mkdir(parents=True, exist_ok=True)
alert_path.write_text(json.dumps(rules, indent=2) + "\n", encoding="utf-8")
