import csv
from calendar import monthrange
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from math import isfinite
from pathlib import Path


@dataclass(frozen=True)
class Station:
    sensors: tuple[str, ...]
    days: dict[date, dict[int, tuple[float | None, ...]]]
    statuses: dict[str, str]


def sensor_value(value: str) -> float | None:
    try:
        number = float(value)
    except ValueError:
        return None
    return number if isfinite(number) else None


def read_station(path: Path) -> Station:
    days = defaultdict(dict)
    invalid_days = set()

    with path.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.reader(stream, delimiter="\t")
        headers = [column.strip() for column in next(reader, [])]
        if "日期" not in headers or "小時" not in headers or len(headers) < 3:
            raise ValueError("資料須包含日期、小時與感測器欄位。")

        day_column = headers.index("日期")
        hour_column = headers.index("小時")
        sensor_columns = [
            index for index in range(len(headers)) if index not in (day_column, hour_column)
        ]
        sensors = tuple(headers[index] for index in sensor_columns)

        for row in reader:
            try:
                day = datetime.strptime(row[day_column].strip().replace("-", "/"), "%Y/%m/%d").date()
                hour = int(row[hour_column])
            except (IndexError, ValueError):
                continue
            if not 0 <= hour < 24:
                continue

            readings = tuple(
                sensor_value(row[index]) if index < len(row) else None for index in sensor_columns
            )
            days[day][hour] = readings
            if None in readings:
                invalid_days.add(day)

    if not days:
        raise ValueError("這個廠區沒有可用的日期與小時資料。")

    statuses = {
        day.isoformat(): "partial" if day in invalid_days or len(hours) < 24 else "complete"
        for day, hours in days.items()
    }
    return Station(sensors, dict(days), statuses)


def period_end(start: date, period: str) -> date:
    if period == "month":
        year, month = (start.year + 1, 1) if start.month == 12 else (start.year, start.month + 1)
        next_month = date(year, month, min(start.day, monthrange(year, month)[1]))
        return next_month - timedelta(days=1)
    return start + timedelta(days=6 if period == "week" else 0)


def series_payload(station: Station, start: date, period: str) -> dict:
    end = period_end(start, period)
    missing = (None,) * len(station.sensors)
    series = [[] for _ in station.sensors]

    for offset in range((end - start).days + 1):
        hours = station.days.get(start + timedelta(days=offset), {})
        for hour in range(24):
            for values, reading in zip(series, hours.get(hour, missing), strict=True):
                values.append(reading)

    return {
        "start": start.isoformat(),
        "end": end.isoformat(),
        "period": period,
        "series": [
            {"name": name, "values": values}
            for name, values in zip(station.sensors, series, strict=True)
        ],
    }
