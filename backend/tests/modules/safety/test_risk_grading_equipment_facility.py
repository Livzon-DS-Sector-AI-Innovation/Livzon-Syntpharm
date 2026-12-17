"""设备设施危险源台账 — HTTP 契约测试（#181）。

测试只从 HTTP 边界观察行为：状态码、响应体、持久化后的读取结果。
安全风险矩阵 5×5 全量取值、必填、L/S 取值、R 只读以及两张台账隔离都在这里覆盖。
"""

from __future__ import annotations

import uuid
from typing import Any, cast

import pytest
from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.safety.risk_grading import derive_equipment_evaluation_grade

BASE_URL = "/api/v1/safety/equipment-facility-hazards"
WORK_ACTIVITY_URL = "/api/v1/safety/work-activity-hazards"

# 组织目录里已被飞书移除的部门：不进选项，也不能作为新值提交
REMOVED_DEPARTMENT = "已撤销车间"


def payload(**overrides: Any) -> dict[str, Any]:
    """构造一条合法的设备设施台账创建请求；L=2、S=C → R=11。"""
    data: dict[str, Any] = {
        "equipment_facility_tag": "R-101 反应釜",
        "inspection_item": "反应釜本体及附件",
        "inspection_standard": "无腐蚀、无泄漏，安全阀校验有效",
        "nonconformity_consequence": "物料泄漏，可能引发火灾或人员灼伤",
        "likelihood_l": 2,
        "severity_s": "C",
        "current_control_measures": ["engineering", "management"],
        "residual_risk": "level_2",
        "control_level": "101车间",
        "execution_level": "workshop",
        "improvement_measures": ["emergency"],
        "remarks": "季度检查重点设备",
    }
    data.update(overrides)
    return data


def work_activity_payload(**overrides: Any) -> dict[str, Any]:
    """构造一条合法的作业活动台账创建请求，用于隔离测试。"""
    data: dict[str, Any] = {
        "position_location": "101车间反应岗",
        "area_activity": "反应釜投料",
        "hazard_name_or_event": "溶剂泄漏",
        "possible_harm": "火灾、爆炸",
        "hazard_type": "化学性危险和有害因素",
        "likelihood_l": "3",
        "exposure_e": "6",
        "consequence_c": "15",
        "control_measures": ["engineering"],
        "residual_risk": "level_2",
        "control_level": "101车间",
        "execution_level": "workshop",
    }
    data.update(overrides)
    return data


async def create(client: AsyncClient, **overrides: Any) -> dict[str, Any]:
    response = await client.post(BASE_URL, json=payload(**overrides))
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert isinstance(data, dict)
    return data


class TestEquipmentFacilityHazardList:
    async def test_list_empty(self, auth_client: AsyncClient) -> None:
        response = await auth_client.get(BASE_URL)

        assert response.status_code == 200
        body = response.json()
        assert body["code"] == 200
        assert body["data"] == []
        assert body["meta"]["total"] == 0

    async def test_anonymous_is_rejected(self, anonymous_client: AsyncClient) -> None:
        response = await anonymous_client.get(BASE_URL)

        assert response.status_code == 401


class TestEquipmentFacilityHazardCreate:
    async def test_create_returns_all_fields_and_computed_r(self, auth_client: AsyncClient) -> None:
        data = await create(auth_client)

        assert data["equipment_facility_tag"] == "R-101 反应釜"
        assert data["inspection_item"] == "反应釜本体及附件"
        assert data["inspection_standard"] == "无腐蚀、无泄漏，安全阀校验有效"
        assert data["nonconformity_consequence"] == "物料泄漏，可能引发火灾或人员灼伤"
        assert data["likelihood_l"] == 2
        assert data["severity_s"] == "C"
        assert data["risk_evaluation_r"] == 11
        assert data["evaluation_grade"] == 2
        assert data["evaluation_grade_label"] == "2级"
        assert data["current_control_measures"] == ["engineering", "management"]
        assert data["residual_risk"] == "level_2"
        assert data["residual_risk_label"] == "2级一般风险"
        assert data["control_level"] == "101车间"
        assert data["execution_level"] == "workshop"
        assert data["improvement_measures"] == ["emergency"]
        assert data["remarks"] == "季度检查重点设备"
        assert data["id"]

    async def test_created_record_appears_in_list(self, auth_client: AsyncClient) -> None:
        created = await create(auth_client)

        response = await auth_client.get(BASE_URL)

        assert response.status_code == 200
        body = response.json()
        assert body["meta"]["total"] == 1
        assert [row["id"] for row in body["data"]] == [created["id"]]

    async def test_client_supplied_r_and_grade_are_ignored(self, auth_client: AsyncClient) -> None:
        data = await create(
            auth_client,
            risk_evaluation_r=999,
            evaluation_grade=4,
            evaluation_grade_label="4级",
        )

        assert data["risk_evaluation_r"] == 11
        assert data["evaluation_grade"] == 2
        assert data["evaluation_grade_label"] == "2级"

        response = await auth_client.get(BASE_URL)
        assert response.status_code == 200
        stored = response.json()["data"][0]
        assert stored["risk_evaluation_r"] == 11
        assert stored["evaluation_grade"] == 2


MATRIX_CELLS = [
    (1, "A", 3),
    (2, "A", 5),
    (3, "A", 7),
    (4, "A", 10),
    (5, "A", 15),
    (1, "B", 5),
    (2, "B", 7),
    (3, "B", 10),
    (4, "B", 15),
    (5, "B", 23),
    (1, "C", 7),
    (2, "C", 11),
    (3, "C", 16),
    (4, "C", 23),
    (5, "C", 35),
    (1, "D", 17),
    (2, "D", 25),
    (3, "D", 37),
    (4, "D", 55),
    (5, "D", 81),
    (1, "E", 22),
    (2, "E", 32),
    (3, "E", 46),
    (4, "E", 68),
    (5, "E", 100),
]


class TestRiskEvaluationMatrix:
    @pytest.mark.parametrize(("likelihood", "severity", "expected"), MATRIX_CELLS)
    async def test_all_25_matrix_cells(
        self,
        auth_client: AsyncClient,
        likelihood: int,
        severity: str,
        expected: int,
    ) -> None:
        data = await create(auth_client, likelihood_l=likelihood, severity_s=severity)

        assert data["risk_evaluation_r"] == expected


def grade_of_r(value: int) -> int:
    if value < 10:
        return 1
    if value < 20:
        return 2
    if value < 40:
        return 3
    return 4


class TestEvaluationGrade:
    @pytest.mark.parametrize(("likelihood", "severity", "expected_r"), MATRIX_CELLS)
    async def test_grade_tracks_all_25_matrix_cells(
        self,
        auth_client: AsyncClient,
        likelihood: int,
        severity: str,
        expected_r: int,
    ) -> None:
        data = await create(auth_client, likelihood_l=likelihood, severity_s=severity)

        assert data["evaluation_grade"] == grade_of_r(expected_r)
        assert data["evaluation_grade_label"] == f"{grade_of_r(expected_r)}级"

    @pytest.mark.parametrize(
        ("risk_evaluation_r", "expected_grade", "expected_label"),
        [
            (3, 1, "1级"),
            (9, 1, "1级"),
            (10, 2, "2级"),
            (19, 2, "2级"),
            (20, 3, "3级"),
            (39, 3, "3级"),
            (40, 4, "4级"),
            (100, 4, "4级"),
        ],
    )
    def test_band_boundaries(self, risk_evaluation_r: int, expected_grade: int, expected_label: str) -> None:
        assert derive_equipment_evaluation_grade(risk_evaluation_r) == (expected_grade, expected_label)


REQUIRED_FIELDS = [
    "equipment_facility_tag",
    "inspection_item",
    "inspection_standard",
    "nonconformity_consequence",
    "likelihood_l",
    "severity_s",
    "current_control_measures",
    "residual_risk",
    "control_level",
    "execution_level",
    "remarks",
]


class TestRequiredFields:
    @pytest.mark.parametrize("field", REQUIRED_FIELDS)
    async def test_each_required_field_is_enforced(self, auth_client: AsyncClient, field: str) -> None:
        body = payload()
        body.pop(field)

        response = await auth_client.post(BASE_URL, json=body)

        assert response.status_code == 422, response.text
        assert field in response.text

    @pytest.mark.parametrize(
        "field",
        [
            "equipment_facility_tag",
            "inspection_item",
            "inspection_standard",
            "nonconformity_consequence",
            "remarks",
        ],
    )
    async def test_blank_text_is_rejected(self, auth_client: AsyncClient, field: str) -> None:
        response = await auth_client.post(BASE_URL, json=payload(**{field: "   "}))

        assert response.status_code == 422, response.text

    async def test_empty_required_multi_select_is_rejected(self, auth_client: AsyncClient) -> None:
        response = await auth_client.post(BASE_URL, json=payload(current_control_measures=[]))

        assert response.status_code == 422, response.text

    async def test_empty_improvement_measures_is_accepted(self, auth_client: AsyncClient) -> None:
        response = await auth_client.post(BASE_URL, json=payload(improvement_measures=[]))

        assert response.status_code == 200, response.text
        assert response.json()["data"]["improvement_measures"] == []

    async def test_omitted_improvement_measures_defaults_to_empty(self, auth_client: AsyncClient) -> None:
        body = payload()
        body.pop("improvement_measures")

        response = await auth_client.post(BASE_URL, json=body)

        assert response.status_code == 200, response.text
        assert response.json()["data"]["improvement_measures"] == []


class TestLikelihoodAndSeverityValidation:
    @pytest.mark.parametrize("value", [0, 6, -1, 2.5])
    async def test_invalid_likelihood_is_rejected(self, auth_client: AsyncClient, value: Any) -> None:
        response = await auth_client.post(BASE_URL, json=payload(likelihood_l=value))

        assert response.status_code == 422, response.text

    @pytest.mark.parametrize("value", ["F", "a", "Z", "", "AB"])
    async def test_invalid_severity_is_rejected(self, auth_client: AsyncClient, value: str) -> None:
        response = await auth_client.post(BASE_URL, json=payload(severity_s=value))

        assert response.status_code == 422, response.text

    @pytest.mark.parametrize("value", [1, 2, 3, 4, 5])
    async def test_likelihood_edges_are_accepted(self, auth_client: AsyncClient, value: int) -> None:
        data = await create(auth_client, likelihood_l=value)

        assert data["likelihood_l"] == value

    @pytest.mark.parametrize("value", ["A", "B", "C", "D", "E"])
    async def test_severity_edges_are_accepted(self, auth_client: AsyncClient, value: str) -> None:
        data = await create(auth_client, severity_s=value)

        assert data["severity_s"] == value


class TestOptionEnforcement:
    @pytest.mark.parametrize(
        "overrides",
        [
            {"current_control_measures": ["bogus"]},
            {"improvement_measures": ["engineering", "bogus"]},
            {"residual_risk": "level_4"},
            {"residual_risk": "4级重大风险"},
            {"execution_level": "department"},
        ],
    )
    async def test_unknown_option_values_are_rejected(
        self, auth_client: AsyncClient, overrides: dict[str, Any]
    ) -> None:
        response = await auth_client.post(BASE_URL, json=payload(**overrides))

        assert response.status_code == 422, response.text

    async def test_all_measure_keys_are_accepted_in_order(self, auth_client: AsyncClient) -> None:
        keys = ["engineering", "management", "education", "ppe", "emergency"]

        data = await create(auth_client, current_control_measures=keys, improvement_measures=keys)

        assert data["current_control_measures"] == keys
        assert data["improvement_measures"] == keys

    @pytest.mark.parametrize("department", ["不存在的部门", REMOVED_DEPARTMENT])
    async def test_unknown_control_level_is_rejected_with_400(self, auth_client: AsyncClient, department: str) -> None:
        """管控层级必须是组织目录现存部门：不存在或已被移除都拒绝。"""
        response = await auth_client.post(BASE_URL, json=payload(control_level=department))

        assert response.status_code == 400, response.text
        assert "不在组织部门列表中" in response.text

    async def test_historical_control_level_survives_unchanged_update(
        self, auth_client: AsyncClient, db_session: Any
    ) -> None:
        """部门被撤销后，老记录只要不改该字段仍可保存其他修改。"""
        created = await create(auth_client)
        await db_session.execute(
            update(EquipmentFacilityHazard)
            .where(EquipmentFacilityHazard.id == uuid.UUID(created["id"]))
            .values(control_level=REMOVED_DEPARTMENT)
        )
        await db_session.flush()

        response = await auth_client.put(f"{BASE_URL}/{created['id']}", json=payload(control_level=REMOVED_DEPARTMENT))

        assert response.status_code == 200, response.text
        assert response.json()["data"]["control_level"] == REMOVED_DEPARTMENT

    @pytest.mark.parametrize(
        ("key", "label"),
        [
            ("level_1", "1级低风险"),
            ("level_2", "2级一般风险"),
            ("level_3", "3级较大风险"),
        ],
    )
    async def test_residual_risk_label_is_derived(self, auth_client: AsyncClient, key: str, label: str) -> None:
        data = await create(auth_client, residual_risk=key)

        assert data["residual_risk"] == key
        assert data["residual_risk_label"] == label


class TestLedgerIsolation:
    async def test_equipment_endpoint_does_not_expose_work_activity_fields(self, auth_client: AsyncClient) -> None:
        data = await create(
            auth_client,
            position_location="不应出现",
            area_activity="不应出现",
            hazard_name_or_event="不应出现",
            possible_harm="不应出现",
            hazard_type="不应出现",
            exposure_e="6",
            consequence_c="15",
            risk_value_d="270",
            control_measures=["engineering"],
        )

        for field in (
            "position_location",
            "area_activity",
            "hazard_name_or_event",
            "possible_harm",
            "hazard_type",
            "exposure_e",
            "consequence_c",
            "risk_value_d",
            "control_measures",
        ):
            assert field not in data

    async def test_work_activity_endpoint_does_not_expose_equipment_fields(self, auth_client: AsyncClient) -> None:
        response = await auth_client.post(
            WORK_ACTIVITY_URL,
            json=work_activity_payload(
                equipment_facility_tag="不应出现",
                inspection_item="不应出现",
                inspection_standard="不应出现",
                nonconformity_consequence="不应出现",
                severity_s="C",
                risk_evaluation_r=11,
                current_control_measures=["engineering"],
                improvement_measures=["engineering"],
                remarks="不应出现",
            ),
        )

        assert response.status_code == 200, response.text
        data = response.json()["data"]
        for field in (
            "equipment_facility_tag",
            "inspection_item",
            "inspection_standard",
            "nonconformity_consequence",
            "severity_s",
            "risk_evaluation_r",
            "current_control_measures",
            "improvement_measures",
            "remarks",
        ):
            assert field not in data

    async def test_cross_ledger_payloads_are_rejected(self, auth_client: AsyncClient) -> None:
        equipment_into_work = await auth_client.post(WORK_ACTIVITY_URL, json=payload())
        work_into_equipment = await auth_client.post(BASE_URL, json=work_activity_payload())

        assert equipment_into_work.status_code == 422, equipment_into_work.text
        assert work_into_equipment.status_code == 422, work_into_equipment.text

    async def test_rows_stay_in_their_own_ledger(self, auth_client: AsyncClient) -> None:
        equipment = await create(auth_client)
        work = await auth_client.post(WORK_ACTIVITY_URL, json=work_activity_payload())
        assert work.status_code == 200, work.text
        work_id = work.json()["data"]["id"]

        equipment_list = await auth_client.get(BASE_URL)
        work_list = await auth_client.get(WORK_ACTIVITY_URL)

        assert equipment_list.status_code == 200
        assert work_list.status_code == 200
        assert [row["id"] for row in equipment_list.json()["data"]] == [equipment["id"]]
        assert [row["id"] for row in work_list.json()["data"]] == [work_id]
        assert equipment["id"] != work_id


# ── #182：编辑 / 软删除 / 筛选 / .xlsx 导出（异步任务 + 轮询 + 下载） ──

import asyncio  # noqa: E402
from io import BytesIO  # noqa: E402

import openpyxl  # noqa: E402
from sqlalchemy import select  # noqa: E402

from app.modules.safety.api.permission_map import SAFETY_RESOURCE_CODES, resolve_code  # noqa: E402
from app.modules.safety.models import EquipmentFacilityHazard  # noqa: E402
from app.modules.safety.service.risk_grading import EquipmentFacilityHazardService  # noqa: E402

EXPORT_JOBS_URL = f"{BASE_URL}/export-jobs"
SAFETY_JOBS_URL = "/api/v1/safety/jobs"


async def wait_export_job(client: AsyncClient, job_id: str) -> dict[str, Any]:
    """轮询导出任务直到离开 running（生成量大时请求内不再等待，任务在后台跑）。"""
    for _ in range(50):
        poll = await client.get(f"{SAFETY_JOBS_URL}/{job_id}")
        assert poll.status_code == 200, poll.text
        state = cast(dict[str, Any], poll.json()["data"])
        if state["status"] != "running":
            return state
        await asyncio.sleep(0.1)
    pytest.fail("导出任务在轮询窗口内未完成")


EXPORT_HEADERS = [
    "序号",
    "设备设施/位号",
    "检查项目",
    "检查标准",
    "不符合标准情况及后果",
    "可能性L",
    "严重性S",
    "危险评价R",
    "评价级别",
    "现有管控措施",
    "建议改进（新增）措施",
    "残余风险",
    "管控层级",
    "执行层级",
    "备注",
]


async def create_variant(client: AsyncClient, **overrides: Any) -> dict[str, Any]:
    """创建一条记录，用于筛选/导出用例。"""
    return await create(client, **overrides)


class TestEquipmentFacilityHazardDetail:
    async def test_get_detail_returns_record(self, auth_client: AsyncClient) -> None:
        created = await create(auth_client)

        response = await auth_client.get(f"{BASE_URL}/{created['id']}")

        assert response.status_code == 200, response.text
        assert response.json()["data"]["id"] == created["id"]
        assert response.json()["data"]["risk_evaluation_r"] == 11

    async def test_get_missing_detail_returns_404(self, auth_client: AsyncClient) -> None:
        response = await auth_client.get(f"{BASE_URL}/00000000-0000-0000-0000-000000000000")

        assert response.status_code == 404, response.text


class TestEquipmentFacilityHazardUpdate:
    async def test_put_recomputes_r_and_ignores_client_value(self, auth_client: AsyncClient) -> None:
        created = await create(auth_client)

        response = await auth_client.put(
            f"{BASE_URL}/{created['id']}",
            json=payload(likelihood_l=5, severity_s="E", risk_evaluation_r=999, evaluation_grade=1),
        )

        assert response.status_code == 200, response.text
        data = response.json()["data"]
        assert data["likelihood_l"] == 5
        assert data["severity_s"] == "E"
        assert data["risk_evaluation_r"] == 100
        assert data["evaluation_grade"] == 4
        assert data["evaluation_grade_label"] == "4级"
        assert data["equipment_facility_tag"] == created["equipment_facility_tag"]

    async def test_put_reapplies_all_create_rules(self, auth_client: AsyncClient) -> None:
        created = await create(auth_client)

        blank = await auth_client.put(f"{BASE_URL}/{created['id']}", json=payload(remarks="   "))
        assert blank.status_code == 422, blank.text

        bad_option = await auth_client.put(f"{BASE_URL}/{created['id']}", json=payload(residual_risk="level_4"))
        assert bad_option.status_code == 422, bad_option.text

        empty_measures = await auth_client.put(f"{BASE_URL}/{created['id']}", json=payload(current_control_measures=[]))
        assert empty_measures.status_code == 422, empty_measures.text

    async def test_update_missing_record_returns_404(self, auth_client: AsyncClient) -> None:
        missing = "00000000-0000-0000-0000-000000000000"

        response = await auth_client.put(f"{BASE_URL}/{missing}", json=payload())
        assert response.status_code == 404, response.text


class TestEquipmentFacilityHazardSoftDelete:
    async def test_deleted_record_leaves_list_and_detail_but_stays_in_table(
        self,
        auth_client: AsyncClient,
        db_session: Any,
    ) -> None:
        created = await create(auth_client)

        response = await auth_client.delete(f"{BASE_URL}/{created['id']}")
        assert response.status_code == 200, response.text
        assert response.json()["message"] == "删除成功"

        list_response = await auth_client.get(BASE_URL)
        assert list_response.status_code == 200
        assert list_response.json()["meta"]["total"] == 0
        assert list_response.json()["data"] == []

        detail_response = await auth_client.get(f"{BASE_URL}/{created['id']}")
        assert detail_response.status_code == 404

        row = await db_session.scalar(
            select(EquipmentFacilityHazard).where(EquipmentFacilityHazard.id == created["id"])
        )
        assert row is not None
        assert row.is_deleted is True

    async def test_delete_missing_record_returns_404(self, auth_client: AsyncClient) -> None:
        response = await auth_client.delete(f"{BASE_URL}/00000000-0000-0000-0000-000000000000")

        assert response.status_code == 404, response.text

    async def test_delete_anonymous_is_rejected(self, anonymous_client: AsyncClient) -> None:
        response = await anonymous_client.delete(f"{BASE_URL}/00000000-0000-0000-0000-000000000000")

        assert response.status_code == 401


class TestEquipmentFacilityHazardFilters:
    async def test_each_filter_works_alone_and_combined(self, auth_client: AsyncClient) -> None:
        await create_variant(
            auth_client, equipment_facility_tag="101-EQ", control_level="101车间", residual_risk="level_1"
        )
        await create_variant(
            auth_client,
            equipment_facility_tag="201-EQ",
            control_level="201车间",
            residual_risk="level_2",
            likelihood_l=5,
            severity_s="E",
        )
        await create_variant(
            auth_client,
            equipment_facility_tag="301-EQ",
            control_level="301车间",
            residual_risk="level_3",
        )

        by_level = await auth_client.get(BASE_URL, params={"control_level": "201车间"})
        assert by_level.status_code == 200
        assert by_level.json()["meta"]["total"] == 1
        assert by_level.json()["data"][0]["equipment_facility_tag"] == "201-EQ"

        by_residual = await auth_client.get(BASE_URL, params={"residual_risk": "level_3"})
        assert by_residual.status_code == 200
        assert by_residual.json()["meta"]["total"] == 1
        assert by_residual.json()["data"][0]["equipment_facility_tag"] == "301-EQ"

        combined = await auth_client.get(BASE_URL, params={"control_level": "201车间", "residual_risk": "level_2"})
        assert combined.status_code == 200
        assert combined.json()["meta"]["total"] == 1
        assert combined.json()["data"][0]["equipment_facility_tag"] == "201-EQ"

        excluded = await auth_client.get(BASE_URL, params={"control_level": "201车间", "residual_risk": "level_3"})
        assert excluded.status_code == 200
        assert excluded.json()["meta"]["total"] == 0

    @pytest.mark.parametrize(
        "field",
        [
            "equipment_facility_tag",
            "inspection_item",
            "inspection_standard",
            "nonconformity_consequence",
            "remarks",
        ],
    )
    async def test_keyword_searches_every_text_field(self, auth_client: AsyncClient, field: str) -> None:
        marker = f"KEYWORD-{field}"
        await create_variant(auth_client, **{field: f"{marker} 文本"})
        await create_variant(auth_client, equipment_facility_tag="无关键字设备")

        response = await auth_client.get(BASE_URL, params={"keyword": marker})

        assert response.status_code == 200
        assert response.json()["meta"]["total"] == 1
        assert response.json()["data"][0][field] == f"{marker} 文本"

    async def test_keyword_combines_with_other_filters(self, auth_client: AsyncClient) -> None:
        await create_variant(auth_client, equipment_facility_tag="MATCH-EQ", control_level="101车间")
        await create_variant(auth_client, equipment_facility_tag="MATCH-EQ", control_level="201车间")

        response = await auth_client.get(BASE_URL, params={"keyword": "MATCH-EQ", "control_level": "201车间"})

        assert response.status_code == 200
        assert response.json()["meta"]["total"] == 1
        assert response.json()["data"][0]["control_level"] == "201车间"

    async def test_evaluation_grade_filter_and_export(
        self,
        auth_client: AsyncClient,
        fake_export_storage: dict[str, tuple[bytes, str]],
        export_job_session: AsyncSession,
    ) -> None:
        await create_variant(auth_client, equipment_facility_tag="G1-EQ", likelihood_l=1, severity_s="A")
        await create_variant(auth_client, equipment_facility_tag="G2-EQ", likelihood_l=2, severity_s="C")
        await create_variant(auth_client, equipment_facility_tag="G3-EQ", likelihood_l=3, severity_s="D")
        await create_variant(auth_client, equipment_facility_tag="G4-EQ", likelihood_l=5, severity_s="E")

        by_grade = await auth_client.get(BASE_URL, params={"evaluation_grade": 4})
        assert by_grade.status_code == 200
        assert by_grade.json()["meta"]["total"] == 1
        assert by_grade.json()["data"][0]["equipment_facility_tag"] == "G4-EQ"

        combined = await auth_client.get(
            BASE_URL,
            params={"evaluation_grade": 4, "control_level": "101车间", "residual_risk": "level_2"},
        )
        assert combined.status_code == 200
        assert combined.json()["meta"]["total"] == 1

        accepted = await auth_client.post(EXPORT_JOBS_URL, json={"evaluation_grade": 3})
        assert accepted.status_code == 202, accepted.text
        job_id = accepted.json()["data"]["job_id"]
        await wait_export_job(auth_client, job_id)

        download = await auth_client.get(f"{SAFETY_JOBS_URL}/{job_id}/download")
        assert download.status_code == 200, download.text
        sheet = openpyxl.load_workbook(BytesIO(download.content)).active
        assert sheet.max_row == 2
        assert sheet.cell(row=2, column=2).value == "G3-EQ"
        assert sheet.cell(row=2, column=9).value == "3级"

    @pytest.mark.parametrize("value", [0, 5, -1])
    async def test_invalid_evaluation_grade_filter_is_rejected(self, auth_client: AsyncClient, value: int) -> None:
        response = await auth_client.get(BASE_URL, params={"evaluation_grade": value})

        assert response.status_code == 422, response.text


class TestEquipmentFacilityHazardExport:
    async def test_export_job_returns_xlsx_with_chinese_headers_and_filtered_rows(
        self,
        auth_client: AsyncClient,
        fake_export_storage: dict[str, tuple[bytes, str]],
        export_job_session: AsyncSession,
    ) -> None:
        await create_variant(auth_client, equipment_facility_tag="导出命中设备", control_level="201车间")
        await create_variant(auth_client, equipment_facility_tag="导出排除设备", control_level="101车间")

        accepted = await auth_client.post(EXPORT_JOBS_URL, json={"control_level": "201车间"})

        assert accepted.status_code == 202, accepted.text
        job_id = accepted.json()["data"]["job_id"]

        state = await wait_export_job(auth_client, job_id)
        assert state["status"] == "done", state
        assert state["result"]["filename"].startswith("设备设施危险源台账_")
        assert state["result"]["object_key"] in fake_export_storage

        download = await auth_client.get(f"{SAFETY_JOBS_URL}/{job_id}/download")

        assert download.status_code == 200, download.text
        assert download.headers["content-type"].startswith(
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        )
        disposition = download.headers["content-disposition"]
        assert "attachment" in disposition.lower()
        assert ".xlsx" in disposition

        workbook = openpyxl.load_workbook(BytesIO(download.content))
        sheet = workbook.active
        headers = [cell.value for cell in sheet[1]]
        assert headers == EXPORT_HEADERS
        assert sheet.max_row == 2
        assert sheet.cell(row=2, column=2).value == "导出命中设备"
        assert str(sheet.cell(row=2, column=8).value) == "11"
        assert sheet.cell(row=2, column=9).value == "2级"

    async def test_export_job_honors_keyword_and_combined_filters(
        self,
        auth_client: AsyncClient,
        fake_export_storage: dict[str, tuple[bytes, str]],
        export_job_session: AsyncSession,
    ) -> None:
        await create_variant(
            auth_client,
            equipment_facility_tag="组合命中设备",
            inspection_item="组合关键字",
            control_level="201车间",
            residual_risk="level_2",
        )
        await create_variant(
            auth_client,
            equipment_facility_tag="组合排除设备",
            inspection_item="组合关键字",
            control_level="201车间",
            residual_risk="level_3",
        )

        accepted = await auth_client.post(
            EXPORT_JOBS_URL,
            json={"keyword": "组合关键字", "control_level": "201车间", "residual_risk": "level_2"},
        )
        assert accepted.status_code == 202, accepted.text
        job_id = accepted.json()["data"]["job_id"]
        await wait_export_job(auth_client, job_id)

        download = await auth_client.get(f"{SAFETY_JOBS_URL}/{job_id}/download")

        assert download.status_code == 200, download.text
        sheet = openpyxl.load_workbook(BytesIO(download.content)).active
        assert sheet.max_row == 2
        assert sheet.cell(row=2, column=2).value == "组合命中设备"

    async def test_export_submit_requires_authentication(self, anonymous_client: AsyncClient) -> None:
        response = await anonymous_client.post(EXPORT_JOBS_URL, json={})

        assert response.status_code == 401, response.text

    async def test_unknown_export_job_returns_404(self, auth_client: AsyncClient) -> None:
        missing = str(uuid.uuid4())

        state = await auth_client.get(f"{SAFETY_JOBS_URL}/{missing}")
        assert state.status_code == 404, state.text

        download = await auth_client.get(f"{SAFETY_JOBS_URL}/{missing}/download")
        assert download.status_code == 404, download.text

    async def test_failed_export_job_reports_error_and_rejects_download(
        self,
        auth_client: AsyncClient,
        monkeypatch: pytest.MonkeyPatch,
        fake_export_storage: dict[str, tuple[bytes, str]],
    ) -> None:
        async def _boom(self: EquipmentFacilityHazardService, **_: Any) -> bytes:
            raise RuntimeError("生成失败")

        monkeypatch.setattr(EquipmentFacilityHazardService, "export_hazards", _boom)

        accepted = await auth_client.post(EXPORT_JOBS_URL, json={})
        assert accepted.status_code == 202, accepted.text
        job_id = accepted.json()["data"]["job_id"]

        state = await wait_export_job(auth_client, job_id)
        assert state["status"] == "failed", state
        assert state["error"]

        download = await auth_client.get(f"{SAFETY_JOBS_URL}/{job_id}/download")
        assert download.status_code == 400, download.text
        assert fake_export_storage == {}

    def test_export_submit_route_is_authorized_as_read_only(self) -> None:
        read_code, _write_code = SAFETY_RESOURCE_CODES["equipment-facility-hazards"]

        assert resolve_code("POST", "/api/v1/safety/equipment-facility-hazards/export-jobs") == read_code
        assert resolve_code("POST", "/api/v1/safety/equipment-facility-hazards/export-jobs/") == read_code
