"""统一时间入口：东八区（北京时间）。

后端容器默认时区为 UTC，`datetime.date.today()` 取到的是 UTC 日期，
在北京时间 0:00~8:00 之间会比北京时间慢一天。所有「取今天」一律走这里，
避免各处各自取时区导致再次漂移。
"""

from datetime import date, datetime
from zoneinfo import ZoneInfo

_TZ = ZoneInfo("Asia/Shanghai")


def now() -> datetime:
    """当前时刻（东八区）。"""
    return datetime.now(_TZ)


def today() -> date:
    """今天（东八区日期）。"""
    return now().date()
