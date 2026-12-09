import os
import sys
import tempfile
import unittest
from datetime import datetime, timedelta
from unittest.mock import patch

# Use an isolated temporary SQLite database before importing app modules
_tmp_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp_db.close()

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

import app.database as db_mod
from app.models import Base

test_engine = create_engine(
    f"sqlite:///{_tmp_db.name}",
    connect_args={"check_same_thread": False},
)
TestSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)
Base.metadata.create_all(bind=test_engine)

# Patch DB session factory to isolated test DB
db_mod.engine = test_engine
db_mod.SessionLocal = TestSessionLocal

from app.firebase_bridge import _dispatch_snapshot
from app.ingestion import (
    extract_measurements,
    get_all_canonical_nodes,
    ingest_sensor_payload,
)
from app.main import (
    AIChatRequest,
    ai_analyze_node,
    ai_chat,
    ai_network_briefing,
    ai_status,
    create_report,
    get_alerts,
    get_events,
    get_node_prediction,
    get_nodes,
    get_prediction,
    health,
    list_reports,
    receive_sensor_data,
    storage_status,
)
from app.signal_processor import normalize_hazard, normalize_node_id


class TestEnviguardPipeline(unittest.TestCase):
    @classmethod
    def tearDownClass(cls):
        try:
            test_engine.dispose()
            os.unlink(_tmp_db.name)
        except Exception:
            pass

    def test_node_and_hazard_aliasing(self):
        self.assertEqual(normalize_node_id("NODE_01"), "RIVER_01")
        self.assertEqual(normalize_node_id("node_07"), "WATER_01")
        self.assertEqual(normalize_hazard("fire"), "forest_fire")
        self.assertEqual(normalize_hazard(None, "NODE_05"), "landslide")

    def test_hardware_aliases_and_early_prediction_flow(self):
        db = TestSessionLocal()
        try:
            t0 = datetime.utcnow()
            # 1. Safe baseline packet from ESP water node with hardware raw keys
            res1 = ingest_sensor_payload(
                {
                    "node_id": "NODE_07",
                    "hazard": "water_quality",
                    "timestamp": t0.isoformat(),
                    "turbidity_raw": 4.0,
                    "ph_digital": 0,
                    "tds": 210,
                    "water_temp": 26.0,
                    "dissolved_oxygen": 7.8,
                },
                db,
                source="firebase_rtdb",
            )
            self.assertEqual(res1["node_id"], "WATER_01")
            self.assertLess(res1["risk_score"], 35.0)

            # 2. Rapidly escalating ramp across 3 consecutive packets
            for step, (turb, ph_val, tds) in enumerate(
                [(18.0, 6.1, 450), (34.0, 5.4, 720), (48.0, 4.9, 920)], start=1
            ):
                res = ingest_sensor_payload(
                    {
                        "node_id": "WATER_01",
                        "hazard": "water_quality",
                        "timestamp": (t0 + timedelta(seconds=step * 15)).isoformat(),
                        "turbidity": turb,
                        "ph_value": ph_val,
                        "tds": tds,
                        "dissolved_oxygen": 5.0 - step * 0.8,
                    },
                    db,
                    source="firebase_rtdb",
                )

            self.assertTrue(res["early_warning"])
            self.assertGreater(res["predicted_risk"], res["risk_score"] - 5.0)
            self.assertIsNotNone(res["event_id"])

            # 3. Verify all 7 nodes appear in get_all_canonical_nodes even before others report
            nodes = get_all_canonical_nodes(db)
            self.assertEqual(len(nodes), 7)
            water = next(n for n in nodes if n["node_id"] == "WATER_01")
            self.assertTrue(water["online"])
            self.assertEqual(water["data_source"], "firebase_rtdb")
        finally:
            db.close()

    def test_route_handlers_firebase_dispatch_and_llm(self):
        db = TestSessionLocal()
        try:
            # Forest fire payload via receive_sensor_data endpoint handler
            body = receive_sensor_data(
                {
                    "node_id": "NODE_02",
                    "hazard": "fire",
                    "temp": 43.5,
                    "hum": 19.0,
                    "mq2": 62.0,
                    "flame": 1,
                    "wind_speed": 14.0,
                },
                db=db,
            )
            self.assertEqual(body["node_id"], "FOREST_01")
            self.assertEqual(body["hazard"], "forest_fire")
            self.assertGreaterEqual(body["risk_score"], 60.0)
            self.assertIsNotNone(body["event_id"])

            # Firebase RTDB snapshot handler on /nodes/NODE_01 (Flood) & /nodes/NODE_05 (Landslide)
            _dispatch_snapshot(
                {
                    "NODE_01": {
                        "water_level": 68.0,
                        "rainfall": 52.0,
                        "soil_moisture": 74.0,
                    },
                    "NODE_05": {
                        "soil_moisture": 81.0,
                        "rainfall": 55.0,
                        "vibration": 24.0,
                        "tilt": 3.8,
                    },
                },
                "/nodes",
            )

            nodes_resp = get_nodes(db=db)
            self.assertEqual(nodes_resp["count"], 7)
            self.assertGreaterEqual(nodes_resp["online_count"], 3)

            events_resp = get_events(db=db)
            self.assertGreater(events_resp["count"], 0)

            alerts_resp = get_alerts(db=db)
            self.assertGreater(alerts_resp["count"], 0)

            pred_event = get_prediction(body["event_id"], db=db)
            self.assertIn("predicted_risk", pred_event)
            self.assertIn("predicted_risk_15m", pred_event)

            pred_node = get_node_prediction("RIVER_01", db=db)
            self.assertEqual(pred_node["node_id"], "RIVER_01")

            # LLM Analysis + Multi-hazard Cascade Briefing + Interactive Chat
            ai_node = ai_analyze_node("FOREST_01", force=True, db=db)
            self.assertIn("analysis", ai_node)
            self.assertIn("situation_summary", ai_node["analysis"])

            brief = ai_network_briefing(force=True, db=db)
            self.assertIn("briefing", brief)
            # Flood + Landslide both elevated -> should detect hydro-geological cascade
            cascades_text = " ".join(brief["briefing"]["cascading_risks"]).lower()
            self.assertIn("cascade", cascades_text)

            chat = ai_chat(
                AIChatRequest(
                    message="Which node has the highest risk right now?",
                    focus_node_id="FOREST_01",
                ),
                db=db,
            )
            self.assertIn("FOREST_01", chat["reply"])

            status = ai_status()
            self.assertIn("llm", status)
            self.assertIn("firebase", status)
            self.assertEqual(health()["version"], "3.0.0")
        finally:
            db.close()

    def test_hazards_rtdb_schema_flow_rate_and_cloud_reports(self):
        # 1. Flood flow_rate extraction & end-to-end ingestion with "node" + "sensors"
        flood_payload = {
            "node": "RIVER_01",
            "hazard": "flood",
            "sensors": {
                "water_level": 71.0,
                "rainfall": 58.0,
                "flow_rate": 4.2,
            },
        }
        extracted = extract_measurements(flood_payload)
        self.assertAlmostEqual(extracted["flow_rate"], 4.2)

        db = TestSessionLocal()
        try:
            flood_res = ingest_sensor_payload(flood_payload, db, source="firebase_rtdb")
            self.assertEqual(flood_res["node_id"], "RIVER_01")
            self.assertEqual(flood_res["hazard"], "flood")
        finally:
            db.close()

        # 2. /hazards RTDB structure using "node" + "sensors" + "last_update"
        _dispatch_snapshot(
            {
                "air_pollution": {
                    "node": "CITY_01",
                    "last_update": datetime.utcnow().isoformat(),
                    "latitude": 13.09125,
                    "longitude": 80.28145,
                    "gps_fix": True,
                    "satellites": 9,
                    "rssi": -71,
                    "sensors": {
                        "pm25": 95.0,
                        "pm10": 140.0,
                        "aqi": 175.0,
                        "co": 4.2,
                    },
                },
                "chemical_leak": {
                    "node": "INDUSTRY_01",
                    "last_update": datetime.utcnow().isoformat(),
                    "sensors": {
                        "lpg_ppm": 650.0,
                        "co_gas": 62.0,
                        "voc_ppm": 48.0,
                    },
                },
            },
            "/hazards",
        )

        db = TestSessionLocal()
        try:
            nodes_resp = get_nodes(db=db)
            by_id = {n["node_id"]: n for n in nodes_resp["data"]}
            self.assertAlmostEqual(by_id["RIVER_01"]["measurements"]["flow_rate"], 4.2)
            self.assertTrue(by_id["CITY_01"]["online"])
            self.assertTrue(by_id["INDUSTRY_01"]["online"])
            self.assertAlmostEqual(by_id["CITY_01"]["measurements"]["pm25"], 95.0)
            self.assertAlmostEqual(by_id["CITY_01"]["latitude"], 13.09125)
            self.assertAlmostEqual(by_id["CITY_01"]["longitude"], 80.28145)
            self.assertNotIn("gps_fix", by_id["CITY_01"]["measurements"])
            self.assertNotIn("satellites", by_id["CITY_01"]["measurements"])
            self.assertNotIn("rssi", by_id["CITY_01"]["measurements"])
            self.assertAlmostEqual(by_id["INDUSTRY_01"]["measurements"]["gas"], 650.0)
            self.assertAlmostEqual(by_id["INDUSTRY_01"]["measurements"]["voc"], 48.0)

            # 3. Persistent reports & storage status endpoints (Firebase writes mocked offline)
            with patch("app.main.save_report_to_firebase", return_value=True) as mock_save:
                created = create_report(db=db)
                self.assertEqual(created["status"], "saved")
                self.assertIn("report_key", created["report"])
                mock_save.assert_called_once()

            reports_resp = list_reports(db=db)
            self.assertGreaterEqual(reports_resp["count"], 1)
            self.assertEqual(reports_resp["data"][0]["report_key"], created["report"]["report_key"])

            store = storage_status(db=db)
            self.assertIn("firebase", store)
            self.assertGreaterEqual(store["counts"]["reports"], 1)
        finally:
            db.close()


if __name__ == "__main__":
    unittest.main()
