"""Update the latest completed Chicago Bears game from nflverse data."""

import csv
import datetime
import io
import json
import urllib.request
from pathlib import Path


DATA_BASE_URL = "https://raw.githubusercontent.com/nflverse/nfldata/master/data"
GAMES_URL = f"{DATA_BASE_URL}/games.csv"
TEAMS_URL = f"{DATA_BASE_URL}/teams.csv"
BEARS_TEAM = "CHI"
OUTPUT_PATH = Path(__file__).resolve().parents[1] / "docs" / "data" / "bears-latest.json"


def read_csv_rows(url):
    request = urllib.request.Request(
        url,
        headers={"User-Agent": "VibedAboutMe-score-updater"},
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        content = response.read().decode("utf-8-sig")
    return list(csv.DictReader(io.StringIO(content)))


def build_team_names(team_rows):
    names_by_season = {}
    for row in team_rows:
        team = row.get("team", "").strip()
        full_name = row.get("full", "").strip()
        season = row.get("season", "").strip()
        if team and full_name and season:
            names_by_season[(int(season), team)] = full_name
    return names_by_season


def parse_score(value):
    if value is None or value.strip() == "":
        return None
    try:
        return int(value)
    except ValueError:
        return None


def find_latest_completed_game(game_rows):
    completed_games = []
    for row in game_rows:
        if BEARS_TEAM not in (row.get("home_team"), row.get("away_team")):
            continue

        home_score = parse_score(row.get("home_score"))
        away_score = parse_score(row.get("away_score"))
        if home_score is None or away_score is None:
            continue

        try:
            game_date = datetime.date.fromisoformat(row["gameday"])
        except ValueError:
            continue
        completed_games.append((game_date, row, home_score, away_score))

    if not completed_games:
        raise RuntimeError("No completed Chicago Bears games were found.")

    return max(
        completed_games,
        key=lambda item: (item[0], int(item[1].get("week") or 0), item[1].get("game_id", "")),
    )


def get_regular_season_week_count(game_rows, season):
    regular_weeks = [
        int(row["week"])
        for row in game_rows
        if row.get("season") == str(season)
        and row.get("game_type") == "REG"
        and row.get("week", "").isdigit()
    ]
    return max(regular_weeks, default=18)


def main():
    game_rows = read_csv_rows(GAMES_URL)
    team_names = build_team_names(read_csv_rows(TEAMS_URL))
    game_date, game, home_score, away_score = find_latest_completed_game(game_rows)
    season = int(game["season"])
    home_abbreviation = game["home_team"]
    away_abbreviation = game["away_team"]

    payload = {
        "season": season,
        "gameType": game["game_type"],
        "week": int(game["week"]),
        "regularSeasonWeeks": get_regular_season_week_count(game_rows, season),
        "date": game_date.isoformat(),
        "homeTeam": team_names.get((season, home_abbreviation), home_abbreviation),
        "homeScore": home_score,
        "awayTeam": team_names.get((season, away_abbreviation), away_abbreviation),
        "awayScore": away_score,
    }
    content = json.dumps(payload, ensure_ascii=False, indent=4) + "\n"
    encoded_content = content.encode("utf-8")

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    if OUTPUT_PATH.exists() and OUTPUT_PATH.read_bytes() == encoded_content:
        print("The Bears result has not changed.")
        return

    OUTPUT_PATH.write_bytes(encoded_content)
    print(
        f"Updated Bears result: {payload['homeTeam']} {home_score}-{away_score} "
        f"{payload['awayTeam']} ({payload['date']})."
    )


if __name__ == "__main__":
    main()
