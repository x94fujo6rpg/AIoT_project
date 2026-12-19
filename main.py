from datetime import date
from pathlib import Path

import streamlit as st

from src.aiot_web.sensors import read_station, series_payload


ROOT = Path(__file__).resolve().parent
ASSETS = ROOT / "src" / "aiot_web"
TITLE = "環境感測器數據"
PERIODS = ("month", "week", "day")
INITIAL_FILTERS = {"site": "", "start": "", "period": "day"}


@st.cache_data(show_spinner=False)
def load_station(path: Path, modified_ns: int):
    return read_station(path)


def main():
    st.set_page_config(page_title=TITLE, page_icon="🌿", layout="wide")
    st.html(
        "<style>"
        "[data-testid='stMain'] { background: #f4f7f4; }"
        "[data-testid='stMainBlockContainer'] { max-width: none; padding: 0; }"
        "[data-testid='stHeader'] { background: transparent; pointer-events: none; }"
        "[data-testid='stToolbar'] { pointer-events: auto; }"
        "</style>"
    )

    stations = {path.stem: path for path in sorted((ROOT / "data").glob("*.csv"))}

    # streamlit header workaround
    st.html(
        """
        <style>
            header[data-testid="stHeader"], div[data-testid="stToolbar"] {
                pointer-events: none;
                background: transparent;
            }
            /* 只讓右側的工具按鈕本身可以點擊 */
            header[data-testid="stHeader"] [data-testid="stToolbarActions"],
            header[data-testid="stHeader"] [data-testid="stMainMenu"] {
                pointer-events: auto;
            }
        </style>
        """
    )

    dashboard = st.components.v2.component(
        "sensor_dashboard",
        html=(ASSETS / "dashboard.html").read_text(encoding="utf-8"),
        css=(ASSETS / "dashboard.css").read_text(encoding="utf-8"),
        js=(ASSETS / "dashboard.js").read_text(encoding="utf-8"),
    )

    component_state = st.session_state.get("dashboard")
    requested = getattr(component_state, "filters", None) or INITIAL_FILTERS
    site = requested.get("site")
    period = requested.get("period")
    payload = {"sites": list(stations), "site": site if site in stations else ""}

    if not stations:
        payload["error"] = "找不到可讀取的廠區檔案。"
    elif site in stations:
        path = stations[site]
        try:
            station = load_station(path, path.stat().st_mtime_ns)
        except (OSError, ValueError) as error:
            payload["error"] = str(error) if isinstance(error, ValueError) else "無法讀取廠區檔案。"
        else:
            try:
                start = date.fromisoformat(requested.get("start", ""))
                if not 100 <= start.year <= 9998:
                    start = min(station.days)
            except (TypeError, ValueError):
                start = min(station.days)

            payload["statuses"] = station.statuses
            payload.update(series_payload(station, start, period if period in PERIODS else "day"))

    dashboard(
        key="dashboard",
        data=payload,
        default={"filters": INITIAL_FILTERS},
        on_filters_change=lambda: None,
    )


if __name__ == "__main__":
    main()
