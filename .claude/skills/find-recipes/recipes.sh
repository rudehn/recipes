#!/usr/bin/env bash
# Find recipes, read one, and save a draft to the Rude Food recipe box through its API.
#
#   recipes.sh search <dish>          search the curated sites; one draft per result
#   recipes.sh read <url>             read any recipe page into a draft
#   recipes.sh show <n>               a draft's ingredients and steps
#   recipes.sh save <n> [tag ...]     save draft n with exactly these tags, plus its photo;
#                                     a "meal:<breakfast|lunch|dinner|snack>" argument is a meal,
#                                     and any given replace the draft's suggested meals
#
# Drafts are the importer's own output, kept as files and saved untouched, so
# nothing is retyped between reading a recipe and saving it. A summary line is
# printed per draft instead of the draft, to keep the output small.
#
# MISE_API overrides the API base (default: the home server).
set -euo pipefail

API="${MISE_API:-https://recipes.werewolf-orfe.ts.net/api}"
APP="${API%/api}"
DRAFTS="${TMPDIR:-/tmp}/rude-food-recipe-drafts"
mkdir -p "$DRAFTS"

die() { echo "error: $*" >&2; exit 1; }

# POST JSON; print the body on 2xx, else the API's own detail and fail.
post() {
  local path="$1" body="$2" out code
  out="$(mktemp)"
  code="$(curl -sS -m 120 -o "$out" -w '%{http_code}' -X POST "$API$path" \
    -H 'Content-Type: application/json' --data-binary "$body")" || { rm -f "$out"; die "could not reach $API"; }
  if [[ "$code" != 2* ]]; then
    local detail
    detail="$(jq -r '.detail | if type == "string" then . else tostring end' "$out" 2>/dev/null || cat "$out")"
    rm -f "$out"
    die "HTTP $code from $path: $detail"
  fi
  cat "$out"; rm -f "$out"
}

next_id() {
  local n=1
  while [[ -e "$DRAFTS/$n.json" ]]; do n=$((n + 1)); done
  echo "$n"
}

# One line per draft: number, then the facts that matter for choosing.
summarize() {
  jq -c --arg n "$1" --arg app "$APP" '{
    n: ($n | tonumber),
    title, site: .source_label, url: .source_url,
    total_minutes: (if .prep_minutes == null and .cook_minutes == null then null
                    else ((.prep_minutes // 0) + (.cook_minutes // 0)) end),
    servings, ingredients: (.ingredients | length),
    suggested_tags: .tags, suggested_meals: .meals,
    already_saved: (if .saved_recipe_id then "\($app)/recipes/\(.saved_recipe_id)" else null end)
  }' "$DRAFTS/$1.json"
}

cmd="${1:-}"; shift || true
case "$cmd" in
  search)
    [[ $# -ge 1 ]] || die "usage: recipes.sh search <dish>"
    results="$(post /import/search "$(jq -n --arg q "$*" '{query: $q}')")"
    count="$(jq length <<<"$results")"
    [[ "$count" -gt 0 ]] || { echo "no results"; exit 0; }
    for i in $(seq 0 $((count - 1))); do
      n="$(next_id)"
      jq ".[$i]" <<<"$results" >"$DRAFTS/$n.json"
      summarize "$n"
    done
    ;;
  read)
    [[ $# -eq 1 ]] || die "usage: recipes.sh read <url>"
    draft="$(post /import/recipe "$(jq -n --arg u "$1" '{url: $u}')")"
    n="$(next_id)"
    echo "$draft" >"$DRAFTS/$n.json"
    summarize "$n"
    ;;
  show)
    [[ $# -eq 1 && -f "$DRAFTS/$1.json" ]] || die "no draft $1"
    jq -r '"# \(.title)  (\(.source_label))",
      (if .description != "" then "\n\(.description)" else empty end),
      "\nIngredients:",
      (.ingredients[] | "- " + ([(.quantity | if . == null then empty elif . == floor then floor | tostring else tostring end), .unit, .name] | map(select(. != null and . != "")) | join(" "))),
      "\nSteps:\n\(.instructions)"' "$DRAFTS/$1.json"
    ;;
  save)
    [[ $# -ge 1 && -f "$DRAFTS/$1.json" ]] || die "no draft ${1:-}"
    file="$DRAFTS/$1.json"; shift
    # Asked again rather than trusted from the draft: the same page may have
    # been saved, here or in the app, since the draft was read.
    url="$(jq -r '.source_url // empty' "$file")"
    if [[ -n "$url" ]]; then
      saved="$(post /import/recipe "$(jq -n --arg u "$url" '{url: $u}')" | jq -r '.saved_recipe_id // empty')"
      [[ -z "$saved" ]] || die "already in the recipe box: $APP/recipes/$saved"
    fi
    # "meal:dinner" names a meal; anything else is a tag. Meals given replace
    # the ones the page suggested; none given keeps the page's.
    body="$(jq '($ARGS.positional | map(select(startswith("meal:")) | ltrimstr("meal:"))) as $meals
      | .tags = ($ARGS.positional | map(select(startswith("meal:") | not)))
      | if ($meals | length) > 0 then .meals = $meals else . end' "$file" --args "$@")"
    recipe="$(post /recipes "$body")"
    id="$(jq -r .id <<<"$recipe")"
    # A saved draft points at its recipe, so saving it twice is refused.
    jq --argjson id "$id" '.saved_recipe_id = $id' "$file" >"$file.tmp" && mv "$file.tmp" "$file"
    image="$(jq -r '.image_url // empty' "$file")"
    photo="no photo on the page"
    if [[ -n "$image" ]]; then
      if post "/recipes/$id/image-from-url" "$(jq -n --arg u "$image" '{url: $u}')" >/dev/null; then
        photo="photo attached"
      else
        photo="photo failed (recipe saved without it)"
      fi
    fi
    jq -c --arg link "$APP/recipes/$id" --arg photo "$photo" \
      '{saved: .title, link: $link, tags, meals, photo: $photo}' <<<"$recipe"
    ;;
  *)
    sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'
    exit 1
    ;;
esac
