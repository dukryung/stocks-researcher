#!/usr/bin/env bash
# record.sh <hook event>: write the session's state and progress for the dashboard. Never blocks.
# Besides the hook events it notices, from the commands Claude runs: commits, pushes, merge/pull
# request links and titles, and the reviewer subagent's risk level. At Stop it records a one-line
# summary of the turn (Summary event) from Claude's final message, so the dashboard can title a
# request by what was done instead of by the prompt.
# Subagents: AgentRun (the main conversation started one: type, task, and its result when it ran in
# the foreground), AgentStart/AgentStop (its life, with its closing words), AgentReport (its hand-back
# report). Tool calls inside a subagent carry its agent/agent_id, so the dashboard can tell who did what.
. "$(dirname "$0")/lib.sh"
is_skipped_session && exit 0
in_ci && exit 0

case "$1" in
  SessionStart)
    # The commit the session starts on: verify.sh checks everything changed since, committed or not.
    if [ -n "$SESSION" ] && [ ! -f "$HARNESS_HOME/state/$SESSION.base" ]; then
      git -C "$PROJECT_DIR" rev-parse HEAD >"$HARNESS_HOME/state/$SESSION.base" 2>/dev/null
    fi
    record SessionStart started "$(field .source)"
    ;;
  UserPromptSubmit)
    # The first line of the request, short: what the session is working on. A message Claude Code
    # put in the conversation itself (a subagent's report, a task notification) is not a request.
    prompt="$(field .prompt | head -1 | cut -c1-120)"
    if grep -Eq '^[[:space:]]*<(agent-message|task-notification|system-reminder)[[:space:]>]' <<<"$prompt"; then
      record Inbox working "$prompt"
    else
      record UserPromptSubmit working "$prompt"
    fi
    ;;
  PostToolUse)
    tool="$(field .tool_name)"
    target="$(field '.tool_input.file_path // .tool_input.command // .tool_input.description' | head -1 | cut -c1-120)"
    # What the call did, as a person reads it: Bash by its description, an edit by its file.
    case "$tool" in
      Edit|Write|MultiEdit|NotebookEdit)
        KIND=edit; WHAT="$(rel_path "$(field '.tool_input.file_path // .tool_input.notebook_path')")" ;;
      Bash)
        KIND=run; WHAT="$(field .tool_input.description | head -1 | cut -c1-120)"
        [ -n "$WHAT" ] || WHAT="$(field .tool_input.command | head -1 | cut -c1-80)" ;;
      Read|Grep|Glob|LS)
        KIND=read; WHAT="$(rel_path "$(field '.tool_input.file_path // .tool_input.pattern // .tool_input.path' | head -1 | cut -c1-120)")" ;;
      Agent|Task)
        KIND=agent; WHAT="$(field .tool_input.subagent_type): $(field .tool_input.description | head -1 | cut -c1-120)" ;;
      WebFetch|WebSearch)
        KIND=web; WHAT="$(field '.tool_input.url // .tool_input.query' | head -1 | cut -c1-120)" ;;
      SubagentHandback)
        KIND=agent; WHAT="보고서 제출" ;;
      *)
        KIND=other; WHAT="$tool" ;;
    esac
    record PostToolUse working "$tool $target"
    WHAT=""; KIND=""
    case "$tool" in
      Agent|Task)
        # The main conversation started a subagent: who, for what, and (when it ran in the
        # foreground) how it ended. A background one reports at SubagentStop.
        REC_AGENT="$(field .tool_input.subagent_type)"; REC_AGENT="${REC_AGENT:-general-purpose}"
        REC_AGENT_ID="$(field .tool_response.agentId)"
        WHAT="$(field .tool_input.description | head -1 | cut -c1-120)"
        if [ "$(field .tool_response.status)" = completed ]; then
          sum="$(jq -r '.tool_response.content | if type == "array" then map(.text? // empty) | join("\n") elif type == "string" then . else empty end' <<<"$INPUT" 2>/dev/null | summary_line)"
          record AgentRun done "$sum"
        else
          record AgentRun running ""
        fi
        REC_AGENT=""; REC_AGENT_ID=""; WHAT=""
        ;;
      SubagentHandback)
        # Its report: the first line is the subagent's own summary of what it did.
        record AgentReport done "$(field .tool_input.message | summary_line)"
        ;;
    esac
    if [ "$tool" = Bash ]; then
      cmd="$(field .tool_input.command)"
      resp="$(jq -r '.tool_response | if type == "string" then . else ((.stdout // "") + "\n" + (.stderr // "")) end' <<<"$INPUT" 2>/dev/null)"
      if grep -Eq '(^|[^A-Za-z0-9_])git([[:space:]].*)?[[:space:]]commit([[:space:]]|$)' <<<"$cmd"; then
        headf="$HARNESS_HOME/state/${SESSION:-nosession}.head"
        head="$(git -C "$PROJECT_DIR" rev-parse HEAD 2>/dev/null)"
        if grep -Eq '^\[[^]]+ [0-9a-f]{7,}\]' <<<"$resp"; then
          record Commit done "$(grep -Eo '^\[[^]]+ [0-9a-f]{7,}\].*' <<<"$resp" | head -1 | cut -c1-120)"
        elif [ -n "$head" ] && [ "$head" != "$(cat "$headf" 2>/dev/null)" ] \
          && [ $(( $(date +%s) - $(git -C "$PROJECT_DIR" log -1 --format=%ct 2>/dev/null || echo 0) )) -lt 300 ]; then
          # A quiet commit (-q) prints nothing: the project's HEAD moved to a fresh commit.
          record Commit done "$(git -C "$PROJECT_DIR" log -1 --format="[$(branch_name) %h] %s" 2>/dev/null | cut -c1-120)"
        fi
        [ -n "$head" ] && echo "$head" >"$headf"
      fi
      if grep -Eq '(^|[;&|[:space:]])git([[:space:]]+-[cC][[:space:]]+[^[:space:]]+)*[[:space:]]+push([[:space:]]|$)' <<<"$cmd" \
        && grep -Eq -- '->' <<<"$resp"; then
        record Push done "$(grep -Eo -- '-> [^[:space:]]+' <<<"$resp" | head -1 | sed 's/^-> //')"
      fi
      # Every merge/pull request link in the output of a command that can open one (one command may
      # open several). Links that a command only prints (reading old logs, a transcript, an issue)
      # are not merge requests of this work.
      mrs=""
      if grep -Eq '(^|[;&|[:space:]])git([[:space:]]+-[cC][[:space:]]+[^[:space:]]+)*[[:space:]]+push([[:space:]]|$)|(glab|gh)[[:space:]]+(mr|pr)[[:space:]]+create|merge_requests.*(-X|--request)[[:space:]]*POST|(-X|--request)[[:space:]]*POST.*merge_requests|merge_requests.*([[:space:]](-d|-F|-f)[[:space:]]|--data|--form|--field)|([[:space:]](-d|-F|-f)[[:space:]]|--data|--form|--field).*merge_requests' <<<"$cmd"; then
        mrs="$(grep -Eo 'https://[^[:space:]"\\]+/(-/merge_requests|pull)/[0-9]+' <<<"$resp" | awk '!seen[$0]++')"
      fi
      while IFS= read -r mr; do
        [ -n "$mr" ] && record MR done "$mr"
      done <<<"$mrs"
      if [ -n "$mrs" ]; then
        # The title given with GitLab's push option: what this merge request does.
        title="$(grep -Eo 'merge_request\.title=[^"'\'']*' <<<"$cmd" | head -1 | sed 's/^merge_request\.title=//' | cut -c1-160)"
        [ -n "$title" ] && record Summary mr "$title"
      fi
    fi
    ;;
  Stop)
    # One line about what this turn did: a "요약:" line if Claude wrote one, else the first
    # sentence-like line of its final message (markdown stripped).
    msg="$(field .last_assistant_message)"
    if [ -z "$msg" ] && [ -f "$TRANSCRIPT" ]; then
      msg="$(tail -n 400 "$TRANSCRIPT" | jq -rs '[.[] | select(.type == "assistant") | .message.content[]? | select(.type == "text") | .text] | last // empty' 2>/dev/null)"
    fi
    [ -n "$msg" ] || exit 0
    line="$(grep -m1 -E '^[[:space:]]*(\*\*)?요약(\*\*)?[[:space:]]*:' <<<"$msg" | sed -E 's/^[[:space:]]*(\*\*)?요약(\*\*)?[[:space:]]*:[[:space:]]*//')"
    [ -n "$line" ] || line="$msg"
    line="$(summary_line <<<"$line")"
    [ -n "$line" ] && record Summary answer "$line"
    ;;
  Notification)
    msg="$(field .message | head -1 | cut -c1-200)"
    case "$(field .notification_type)" in
      idle_prompt) record Notification idle "$msg" ;; # done and waiting for the next request
      *) record Notification waiting "$msg" ;;          # a permission or a question waits for a person
    esac
    ;;
  SubagentStart)
    record AgentStart running ""
    ;;
  SubagentStop)
    agent="$(field .agent_type)"
    risk="$(grep -Eo '위험도: *(low|normal|high)' <<<"$INPUT" | tail -1)"
    sub="$(field .agent_transcript_path)"
    if [ -z "$risk" ] && [ -f "$sub" ]; then
      risk="$(tail -c 20000 "$sub" | grep -Eo '위험도: *(low|normal|high)' | tail -1)"
    fi
    if [ -n "$risk" ] || [ "$agent" = reviewer ]; then
      record Review done "${risk:-리뷰 완료}"
    fi
    # How the subagent ended, in its own words (a hand-back report was recorded as AgentReport).
    last="$(field .last_assistant_message)"
    if [ -z "$last" ] && [ -f "$sub" ]; then
      last="$(tail -n 200 "$sub" | jq -rs '[.[] | select(.type == "assistant") | .message.content[]? | select(.type == "text") | .text] | last // empty' 2>/dev/null)"
    fi
    record AgentStop done "$(summary_line <<<"$last")"
    ;;
  StopFailure)
    err="$(field '.error // .error_type // .reason' | head -1 | cut -c1-200)"
    record StopFailure error "$err"
    notify "🔴 [$(project_name)] 세션 $(short_session) ($(branch_name)) 오류로 멈춤: ${err:-unknown}
▶ claude --resume ${SESSION}"
    ;;
  SessionEnd)
    record SessionEnd ended "$(field .reason)"
    ;;
esac
exit 0
