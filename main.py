from datetime import date
from pathlib import Path

import streamlit as st

from src.aiot_web.sensors import read_station, series_payload


ROOT = Path(__file__).resolve().parent
ASSETS = ROOT / "src" / "aiot_web"
TITLE = "AIoT 雲端整合系統"
PERIODS = ("month", "week", "day")
INITIAL_FILTERS = {"site": "", "start": "", "period": "day"}


@st.cache_data(show_spinner=False)
def load_station(path: Path, modified_ns: int):
    return read_station(path)


def show_home():
    st.html(
        '<section class="app-message app-home" lang="zh-Hant">'
        f'<h1>歡迎使用 {TITLE}</h1>'
        '</section>'
    )


def show_more():
    st.html(
        '<section class="app-message app-more" lang="zh-Hant">'
        '<h1>更多功能開發中...</h1>'
        '</section>'
    )


def save_dashboard_filters():
    st.session_state["dashboard_filters"] = st.session_state["dashboard"].filters


def show_station_records():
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

    requested = st.session_state.get("dashboard_filters", INITIAL_FILTERS)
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
        default={"filters": requested},
        on_filters_change=save_dashboard_filters,
    )


def main():
    st.set_page_config(page_title=TITLE, page_icon="🌿", layout="wide")
    page = st.navigation(
        [
            st.Page(show_home, title="首頁", icon=":material/home:", default=True),
            st.Page(
                show_station_records,
                title="單站點紀錄檢視",
                icon=":material/monitoring:",
                url_path="station-records",
            ),
            st.Page(show_more, title="...更多", icon=":material/more_horiz:", url_path="more"),
        ]
    )
    st.html(ASSETS / "shell.css")
    page.run()


if __name__ == "__main__":
    main()
