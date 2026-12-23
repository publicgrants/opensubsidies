#!/usr/bin/env bash
# Keeps one open issue per failing job. Called by registry-refresh.yml.
set -euo pipefail

title="Registry: $COUNTRY $FEED fails"
label="registry-run"
open=$(gh issue list --state open --label "$label" --limit 100 --json number,title |
  jq -r --arg title "$title" 'map(select(.title == $title))[0].number // empty')

if [ "$OUTCOME" = "success" ]; then
  [ -z "$open" ] || gh issue close "$open" --comment "It works again: $RUN_URL"
  exit 0
fi

body=$(mktemp)
{
  if [ -s "$REPORT_FILE" ]; then cat "$REPORT_FILE"; else echo "The run stopped before it could write a report."; fi
  printf '\n[See the run](%s)\n' "$RUN_URL"
} > "$body"

if [ -n "$open" ]; then
  gh issue comment "$open" --body-file "$body"
  exit 0
fi
{
  printf '\nIf the data is unusual but right, run the workflow by hand with "Write although the data looks unusual".\n'
  printf '\n<details><summary>What earlier problems with this country taught us</summary>\n\n'
  sed 's/^# /### /' "lessons/$COUNTRY.md"
  printf '\n</details>\n'
} >> "$body"
gh label create "$label" --color D4C5F9 --description "A refresh job that fails" --force
gh issue create --title "$title" --label "$label" --body-file "$body"
