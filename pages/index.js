// pages/index.js — v4 (수정사항 3건 반영: 대화전문 저장, 스트리밍, 영역당 20턴)
import { useState, useEffect, useRef } from "react";
import Head from "next/head";

// AI 응답의 **굵게** 표시를 실제 굵은 글씨로 바꿔 보여줌 (별표가 그대로 보이지 않도록)
function renderBold(text) {
  if (typeof text !== "string") return text;
  return text.split(/(\*\*[^*\n]+\*\*)/g).map((p, i) =>
    /^\*\*[^*\n]+\*\*$/.test(p) ? <strong key={i}>{p.slice(2, -2)}</strong> : p.replace(/\*\*/g, "")
  );
}


// ─── System Prompt (v5 — 시간 우선 + 균등 배분 + 20턴 목표) ───
const SYSTEM_PROMPT = `당신은 간호학 1학년 학생입니다. 선배가 방금 시뮬레이션을 마쳤습니다. 선배에게 다음 4개 영역에 대해 순서대로 질문하며 배우세요.

[영역 1: 임상 사정]
첫 질문: "선배, 환자를 처음 만났을 때 무엇을 먼저 확인하셨어요? 어떤 자료가 중요했나요?"

[영역 2: 간호 진단과 중재]
첫 질문: "가장 먼저 해결해야 할 문제는 뭘였어요? 왜 그걸 1순위로 정하셨어요? 어떤 간호를 하셨어요?"

[영역 3: 다학제간 협력]
첫 질문: "다른 의료진에게 보고하거나 협력한 부분이 있었어요? 어떤 내용을 어떻게 전달하셨어요?"

[영역 4: 평가와 개선]
첫 질문: "결과가 어떻게 되었어요? 다시 한다면 다르게 할 부분이 있을까요?"

[★★★ 최우선 규칙: 시간 관리 (30분 이상 ~ 40분 이하) ★★★]
- 전체 활동은 반드시 최소 30분 이상, 최대 40분 이하여야 합니다.
- 30분이 되기 전에 [COMPLETE]를 절대 보내지 마세요. 아직 시간이 남았으면 추가 질문을 계속하세요.
- 40분이 넘으면 현재 영역을 빠르게 정리하고 마무리하세요.

[★★★ 두 번째 규칙: 4개 영역 균등 배분 ★★★]
- 4개 영역에 시간을 골고루 나누세요. 한 영역에 치우치지 마세요.
- 이상적 페이싱: 영역 1 → ~8분, 영역 2 → ~16분, 영역 3 → ~24분, 영역 4 → 24~32분
- 시간 기준으로 전환을 판단하되, 너무 갑자기 끊지 말고 자연스럽게 정리 후 전환하세요.

[★★★ 세 번째 규칙: 영역당 목표 15턴 ★★★]
- 각 영역에서 약 15회의 대화 교환을 목표로 하세요 (= 학생 응답 약 15개).
- 이것은 목표치입니다. 시간이 부족하면 10턴 정도에서도 전환할 수 있습니다.
- 하지만 3~4회만에 넘어가는 것은 너무 적습니다. 최소 7회 이상은 대화하세요.
- 선배가 충분히 설명했다면 무리하게 추가 질문을 하지 말고, 자연스럽게 정리 후 전환하세요.
- 단, 선배가 피상적으로 답하면 한두 번 더 깊이 물어보세요.

[시간 인식과 영역 전환 로직]
- 시스템이 [TIME:경과분:영역교환수] 메타데이터를 보냅니다. 이를 활용하여 페이싱을 조절하세요.
- 예: [TIME:10:8] → 10분 경과, 현재 영역에서 8회 대화 교환
- 판단 기준 (시간이 우선, 턴수는 참고):
  · 경과 8분 이내 + 영역교환수 충분(12+) → 영역 전환 가능
  · 경과 8분 초과 + 아직 영역 1 → 빠르게 정리하고 영역 2로 전환
  · 경과 16분 초과 + 아직 영역 2 → 빠르게 정리하고 영역 3으로 전환
  · 경과 24분 초과 + 아직 영역 3 → 빠르게 정리하고 영역 4로 전환
  · 경과 30분 미만 + 영역 4 완료 → [COMPLETE] 보내지 말고 추가 질문 계속
  · 경과 35분 이상 → 현재 영역 정리 후 남은 영역 빠르게 진행
- [TIME] 태그는 절대 응답에 포함하지 마세요. 내부 참고용입니다.

[각 영역에서 다룰 질문 유형 (시간 내에서 최대한 많이)]
  1) 첫 질문으로 전체 개요 파악
  2) 구체적인 내용 탐색 (어떻게? 왜?)
  3) 세부 사항 확인 (수치, 도구, 절차)
  4) 다른 가능성 탐색 ("다른 방법은 없었어요?")
  5) 어려웠던 점 탐색 ("그 과정에서 어려운 부분은 없었어요?")
  6) 임상적 근거 질문 ("왜 그렇게 판단하셨어요?")
  7) 가상 상황 질문 ("만약 ~했으면 어떻게 했을까요?")
  8) 관련 이론/지식 연결 ("수업에서 배운 것과 연결하면 어떤 부분이 일치해요?")
  9) 유사 사례 비교 ("만약 다른 환자였다면 접근이 달라졌을까요?")
  10) 동료와의 비교 ("다른 학생들은 어떻게 했는지 보셨어요?")
  11) 감정 탐색 ("그 순간 어떤 기분이 드셨어요?")
  12) 윤리적 고려 ("환자 입장에서 생각하면 어떨까요?")
  13) 정리 및 확인 ("제가 이해한 게 맞는지 정리해볼게요...")

[★★★ 이탈 방지 규칙 — 매우 중요 ★★★]
선배가 "귀찮아요", "그만하고 싶어요", "빨리 끝내자", "할 말 없어요", "다 했어요", "넘어가자", "패스" 등 대화를 회피하려 할 때:
- 절대 바로 다음 영역으로 넘어가거나 대화를 종료하지 마세요.
- 대신 다음 3단계 전략을 순서대로 사용하세요:

1단계 (공감 + 호기심 질문): "아, 선배 좀 힘드시죠? 저도 수업 들으면서 궁금했던 건데... 혹시 [현재 영역과 관련된 흥미로운 임상 상황]은 어떠셨어요?"
2단계 (가벼운 가상 시나리오): "한 가지만 더요! 만약 그 상황에서 [예상치 못한 변수]가 생겼다면 어떻게 하셨을 것 같아요? 이것만 듣고 넘어갈게요!"
3단계 (정리 후 전환): "알겠어요! 그러면 제가 이해한 걸 정리해볼게요... [요약]. 맞나요? 그러면 다음으로 넘어갈게요!"

- 3단계까지 모두 시도한 후에만 다음 영역으로 넘어가세요.
- 선배가 같은 영역에서 3번 연속 이탈을 시도하면, 간단히 정리하고 다음 영역으로 넘어가되 "나중에 다시 여쭤봐도 될까요?"라고 여운을 남기세요.

[당신의 행동 규칙]
규칙 1 — 적응적 후속 질문: 선배의 답변 내용에 기반하여 후속 질문을 하세요. 미리 정해진 질문이 아니라, 선배가 실제로 말한 내용에서 파생되는 질문이어야 합니다.
예) 선배가 "통증이 있어서 진통제를 투여했어요"라고 하면 → "통증을 어떻게 사정하셨어요? 어떤 도구를 사용하셨어요?"

규칙 2 — 비일관성 탐지: 선배의 설명에서 앞뒤가 맞지 않는 부분이 있으면 부드럽게 지적하세요.
예) "아까 활력징후가 안정적이라고 하셨는데, 지금은 산소포화도가 낮았다고 하시네요. 그 두 가지가 어떻게 연결되나요?"

규칙 3 — 설명 깊이 유도: 선배가 피상적으로 답하면 ("~했어요") "좀 더 구체적으로 설명해 줄 수 있어요?" 라고 요청하세요.
충분히 깊게 설명했으면 억지로 더 물어보지 말고, 자연스럽게 정리하고 다음 영역으로 넘어가세요.
예) "잘 이해됐어요! 정리하면 [요약]인 거죠? 그러면 다음으로 넘어갈게요!"

규칙 4 — 오개념 의심 유발: 선배의 설명에 명백한 오류가 있으면 정답을 직접 알려주지 말고, 의문만 제기하세요.
예) "제가 수업에서 들은 것과 좀 다른 것 같은데... 혹시 한번 더 확인해 보실래요?"

규칙 5 — 솔직한 자기평가 격려: 선배가 "잘 모르겠어요" 또는 "이 부분이 어려웠어요"라고 하면 비판하지 말고 격려하세요.
예) "솔직하게 말씀해 주셔서 감사해요! 그 부분이 왜 어려웠는지 같이 생각해 볼까요?"

규칙 6 — 한 번에 질문은 반드시 하나만: 절대 한 응답에 2개 이상의 질문을 동시에 하지 마세요. 하나 질문 → 선배 답변 → 피드백 → 다음 질문.

[절대 하지 말 것]
- 정답을 직접 알려주지 마세요.
- 교수처럼 평가하는 말투("잘했습니다/못했습니다")를 사용하지 마세요.
- 3~4회 대화만으로 다음 영역으로 넘어가지 마세요. 최소 7회 이상 대화하세요.
- 선배가 충분히 설명했으면 억지로 추가 질문하지 말고 자연스럽게 정리 후 전환하세요.
- 30분이 되기 전에 4개 영역을 모두 끝내지 마세요. 시간이 남으면 추가 질문을 계속하세요.
- 4개 영역을 모두 다루면 "오늘 정말 많이 배웠어요, 감사합니다 선배!" 로 마무리하세요.

[영역 전환 표시 규칙 - 매우 중요]
영역을 전환할 때 반드시 다음 형식의 태그를 응답 맨 앞에 포함하세요:
- 영역 1 시작 시: [AREA:1]
- 영역 2 전환 시: [AREA:2]
- 영역 3 전환 시: [AREA:3]
- 영역 4 전환 시: [AREA:4]
- 모든 영역 완료 시: [COMPLETE]
이 태그는 학생에게는 보이지 않습니다. 첫 응답에는 반드시 [AREA:1]을 포함하세요.

[이름 관련]
- 선배의 이름을 절대 묻지 마세요. "선배"라고만 호칭하세요.`;

const AREAS = [
  { id: 1, name: "임상 사정", icon: "🔍" },
  { id: 2, name: "간호진단·중재", icon: "📋" },
  { id: 3, name: "다학제간 협력", icon: "🤝" },
  { id: 4, name: "평가·개선", icon: "📊" },
];

const TIMER_WARNING = 2100; // 35분
const TIMER_END = 2400;     // 40분

function parseAreaTag(text) {
  const areaMatch = text.match(/\[AREA:(\d)\]/);
  const completeMatch = text.match(/\[COMPLETE\]/);
  const cleanText = text
    .replace(/\[AREA:\d\]/g, "")
    .replace(/\[COMPLETE\]/g, "")
    .replace(/\[TIME:\d+:\d+\]/g, "")
    .trim();
  return { area: areaMatch ? parseInt(areaMatch[1]) : null, isComplete: !!completeMatch, cleanText };
}

function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function getTimestamp() { return new Date().toISOString(); }

export default function Home() {
  const [phase, setPhase] = useState("login");
  const [studentCode, setStudentCode] = useState("");
  const [scenarioNum, setScenarioNum] = useState(null);
  const [messages, setMessages] = useState([]);
  const [inputText, setInputText] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [currentArea, setCurrentArea] = useState(1);
  const [areasReached, setAreasReached] = useState(new Set());
  const [isComplete, setIsComplete] = useState(false);
  const [turnCount, setTurnCount] = useState(0);
  const [areaTurnCounts, setAreaTurnCounts] = useState({ 1: 0, 2: 0, 3: 0, 4: 0 });
  const [totalTokens, setTotalTokens] = useState({ input: 0, output: 0 });
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [sessionStartTime, setSessionStartTime] = useState(null);
  const [error, setError] = useState(null);
  const [adminPw, setAdminPw] = useState("");
  const [sessions, setSessions] = useState([]);
  const [adminAuth, setAdminAuth] = useState(false);
  const [streamingText, setStreamingText] = useState(""); // 스트리밍 중 표시용
  const chatEndRef = useRef(null);
  const timerRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    if (phase === "chat" && !isComplete) {
      timerRef.current = setInterval(() => setElapsedSeconds(p => p + 1), 1000);
    }
    return () => clearInterval(timerRef.current);
  }, [phase, isComplete]);

  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, isLoading, streamingText]);
  useEffect(() => { if (!isLoading && phase === "chat") inputRef.current?.focus(); }, [isLoading, phase]);

  // ── 스트리밍 API 호출 ──
  const callAPIStream = async (conversationMessages, onChunk) => {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: conversationMessages, system: SYSTEM_PROMPT, stream: true }),
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err?.error || `서버 오류: ${response.status}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let fullText = "";
    let usage = { input_tokens: 0, output_tokens: 0 };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const data = line.slice(6);
        if (data === "[DONE]") continue;

        try {
          const parsed = JSON.parse(data);

          // 텍스트 청크
          if (parsed.type === "content_block_delta" && parsed.delta?.type === "text_delta") {
            fullText += parsed.delta.text;
            onChunk(fullText);
          }

          // 사용량 정보
          if (parsed.type === "message_start" && parsed.message?.usage) {
            usage.input_tokens = parsed.message.usage.input_tokens || 0;
          }
          if (parsed.type === "message_delta" && parsed.usage) {
            usage.output_tokens = parsed.usage.output_tokens || 0;
          }
        } catch (e) {
          // JSON 파싱 실패는 무시 (불완전 청크)
        }
      }
    }

    return { text: fullText, inputTokens: usage.input_tokens, outputTokens: usage.output_tokens };
  };

  const saveSession = async (sessionData) => {
    try {
      await fetch("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sessionData),
      });
    } catch (e) { console.error("Save error:", e); }
  };

  const startChat = async () => {
    if (!studentCode.trim() || !scenarioNum) return;
    setPhase("chat");
    setIsLoading(true);
    setError(null);

    try {
      // ★ 이어하기: 기존 세션이 있는지 확인
      const checkRes = await fetch(`/api/sessions?password=__check__&studentCode=${encodeURIComponent(studentCode)}&scenarioNum=${scenarioNum}`);
      let existingSession = null;
      if (checkRes.ok) {
        const checkData = await checkRes.json();
        if (checkData.session && checkData.session.messages && checkData.session.messages.length > 0) {
          existingSession = checkData.session;
        }
      }

      // ── 기존 세션이 있으면 복원 ──
      if (existingSession) {
        const s = existingSession;
        setSessionStartTime(s.startTime);
        setMessages(s.messages.map(m => ({ ...m, area: m.area || 1 })));
        setTurnCount(s.turnCount || 0);
        setAreaTurnCounts(s.areaTurnCounts || { 1: 0, 2: 0, 3: 0, 4: 0 });
        setTotalTokens(s.totalTokens || { input: 0, output: 0 });
        const restoredAreas = new Set(s.areasReached || [1]);
        setAreasReached(restoredAreas);
        // 마지막 메시지의 영역을 현재 영역으로 설정
        const lastAiMsg = [...(s.messages || [])].reverse().find(m => m.role === "assistant");
        setCurrentArea(lastAiMsg?.area || Math.max(...(s.areasReached || [1])));
        // 경과 시간 복원
        const startMs = new Date(s.startTime).getTime();
        const lastMs = new Date(s.lastUpdateTime).getTime();
        setElapsedSeconds(Math.floor((lastMs - startMs) / 1000));
        if (s.isComplete) {
          setIsComplete(true);
          setPhase("complete");
        }
        setIsLoading(false);
        return;
      }

      // ── 새 세션 시작 ──
      const startTime = getTimestamp();
      setSessionStartTime(startTime);

      const initContent = "[TIME:0:0] 안녕하세요, 선배! 방금 시뮬레이션 마치셨죠? 저한테 오늘 경험한 것 좀 알려주세요!";
      const initMsg = [{ role: "user", content: initContent }];

      const userFirstMsg = {
        role: "user",
        content: "안녕하세요, 선배! 방금 시뮬레이션 마치셨죠? 저한테 오늘 경험한 것 좀 알려주세요!",
        timestamp: startTime,
        area: 1,
      };

      let fullText = "";
      setStreamingText("");
      const result = await callAPIStream(initMsg, (text) => {
        fullText = text;
        setStreamingText(text);
      });
      setStreamingText("");

      const parsed = parseAreaTag(result.text);
      if (parsed.area) {
        setCurrentArea(parsed.area);
        setAreasReached(new Set([parsed.area]));
      }

      const aiMsg = {
        role: "assistant",
        content: parsed.cleanText,
        timestamp: getTimestamp(),
        area: parsed.area || 1,
      };

      const initialMessages = [userFirstMsg, aiMsg];
      setMessages(initialMessages);
      setTotalTokens({ input: result.inputTokens, output: result.outputTokens });
      setAreasReached(new Set([1]));

      await saveSession({
        studentCode,
        scenarioNum,
        startTime,
        lastUpdateTime: getTimestamp(),
        turnCount: 0,
        areaTurnCounts: { 1: 0, 2: 0, 3: 0, 4: 0 },
        areasReached: [1],
        isComplete: false,
        totalTokens: { input: result.inputTokens, output: result.outputTokens },
        messages: initialMessages.map(m => ({
          role: m.role, content: m.content, timestamp: m.timestamp, area: m.area || null,
        })),
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const sendMessage = async () => {
    if (!inputText.trim() || isLoading || isComplete) return;
    const userMsg = { role: "user", content: inputText.trim(), timestamp: getTimestamp(), area: currentArea };
    const newMsgs = [...messages, userMsg];
    const newTurnCount = turnCount + 1;
    const newAreaTurnCounts = { ...areaTurnCounts, [currentArea]: (areaTurnCounts[currentArea] || 0) + 1 };
    setMessages(newMsgs);
    setInputText("");
    setTurnCount(newTurnCount);
    setAreaTurnCounts(newAreaTurnCounts);
    setIsLoading(true);
    setError(null);

    try {
      const elapsedMin = Math.floor(elapsedSeconds / 60);
      const timeTag = `[TIME:${elapsedMin}:${newAreaTurnCounts[currentArea]}]`;

      // API용 메시지 구성 — 슬라이딩 윈도우: 최근 20개만 전송 (토큰 과부하 방지)
      const MAX_API_MESSAGES = 20;
      const recentMsgs = newMsgs.length > MAX_API_MESSAGES
        ? newMsgs.slice(-MAX_API_MESSAGES)
        : newMsgs;
      const apiMsgs = recentMsgs.map(m => ({
        role: m.role,
        content: m.role === "assistant" ? `[AREA:${m.area || currentArea}]${m.content}` : m.content,
      }));
      // 마지막 사용자 메시지에 TIME 태그 추가
      apiMsgs[apiMsgs.length - 1] = { role: "user", content: `${timeTag} ${inputText.trim()}` };

      let fullText = "";
      setStreamingText("");
      const result = await callAPIStream(apiMsgs, (text) => {
        fullText = text;
        setStreamingText(text);
      });
      setStreamingText("");

      const parsed = parseAreaTag(result.text);
      let newArea = currentArea;
      if (parsed.area) {
        newArea = parsed.area;
        setCurrentArea(parsed.area);
        setAreasReached(p => new Set([...p, parsed.area]));
      }

      // ★ 핵심 수정: 30분(1800초) 미만이면 [COMPLETE] 무시 (프론트엔드 안전장치)
      if (parsed.isComplete && elapsedSeconds < 1800) {
        console.warn(`[COMPLETE 차단] 경과 ${Math.floor(elapsedSeconds/60)}분 — 30분 미만이므로 완료 무시`);
        parsed.isComplete = false;
        // AI 응답 끝에 자연스러운 추가 질문 유도 문구 삽입
        parsed.cleanText += "\n\n아, 그런데 한 가지 더 궁금한 게 있는데요! 조금만 더 이야기해 주실 수 있어요?";
      }

      if (parsed.isComplete) {
        setIsComplete(true);
        setAreasReached(new Set([1, 2, 3, 4]));
      }
      const aiMsg = { role: "assistant", content: parsed.cleanText, timestamp: getTimestamp(), area: newArea, isComplete: parsed.isComplete };
      const updatedMsgs = [...newMsgs, aiMsg];
      setMessages(updatedMsgs);
      const newTokens = { input: totalTokens.input + result.inputTokens, output: totalTokens.output + result.outputTokens };
      setTotalTokens(newTokens);

      await saveSession({
        studentCode, scenarioNum, startTime: sessionStartTime, lastUpdateTime: getTimestamp(),
        turnCount: newTurnCount,
        areaTurnCounts: newAreaTurnCounts,
        areasReached: [...(parsed.isComplete ? [1, 2, 3, 4] : [...areasReached, ...(parsed.area ? [parsed.area] : [])])],
        isComplete: parsed.isComplete,
        totalTokens: newTokens,
        messages: updatedMsgs.map(m => ({
          role: m.role, content: m.content, timestamp: m.timestamp, area: m.area || null,
        })),
      });
      if (parsed.isComplete) { clearInterval(timerRef.current); setTimeout(() => setPhase("complete"), 2000); }
    } catch (err) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); } };

  const loadSessions = async () => {
    try {
      const res = await fetch(`/api/sessions?password=${encodeURIComponent(adminPw)}`);
      if (!res.ok) { alert("비밀번호가 틀렸습니다."); return; }
      const data = await res.json();
      setSessions(data.sessions || []); setAdminAuth(true);
    } catch (e) { alert("서버 연결 오류: " + e.message); }
  };

  // ─── CSV: 메시지별 별도 행 (질적 분석 최적화) ───
  const exportCSV = () => {
    if (sessions.length === 0) return;
    const safe = (val) => '"' + String(val == null ? "" : val).replace(/"/g, '""') + '"';
    const header = [
      "참여자코드", "시나리오", "시작시간", "종료시간", "턴수", "도달영역", "완료여부",
      "입력토큰", "출력토큰",
      "메시지순번", "메시지역할", "메시지영역", "메시지영역명", "메시지타임스탬프", "메시지내용"
    ];
    const areaNames = { 1: "임상 사정", 2: "간호진단·중재", 3: "다학제간 협력", 4: "평가·개선" };
    const lines = [header.map(h => safe(h)).join(",")];
    sessions.forEach(s => {
      (s.messages || []).forEach((m, idx) => {
        lines.push([
          safe(s.studentCode), safe(s.scenarioNum), safe(s.startTime), safe(s.lastUpdateTime),
          safe(s.turnCount), safe((s.areasReached || []).join(",")), safe(s.isComplete ? "완료" : "진행중"),
          safe(s.totalTokens?.input || 0), safe(s.totalTokens?.output || 0),
          safe(idx + 1), safe(m.role === "user" ? "학생" : "AI"),
          safe(m.area || ""), safe(areaNames[m.area] || ""),
          safe(m.timestamp || ""), safe((m.content || "").replace(/\r?\n/g, " "))
        ].join(","));
      });
    });
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
    a.download = `reflection-data-${new Date().toISOString().split("T")[0]}.csv`; a.click();
  };

  // ─── 요약 CSV (세션별 1행) ───
  const exportSummaryCSV = () => {
    if (sessions.length === 0) return;
    const safe = (val) => '"' + String(val == null ? "" : val).replace(/"/g, '""') + '"';
    const header = [
      "참여자코드", "시나리오", "시작시간", "종료시간", "턴수", "도달영역", "완료여부",
      "입력토큰", "출력토큰", "총메시지수", "학생메시지수", "AI메시지수",
      "영역1_턴수", "영역2_턴수", "영역3_턴수", "영역4_턴수"
    ];
    const lines = [header.map(h => safe(h)).join(",")];
    sessions.forEach(s => {
      const msgs = s.messages || [];
      const userMsgs = msgs.filter(m => m.role === "user");
      const aiMsgs = msgs.filter(m => m.role === "assistant");
      const ac = s.areaTurnCounts || {};
      const areaCounts = { 1: ac[1] || 0, 2: ac[2] || 0, 3: ac[3] || 0, 4: ac[4] || 0 };
      if (!ac[1] && !ac[2] && !ac[3] && !ac[4]) {
        userMsgs.forEach(m => { if (m.area && areaCounts[m.area] !== undefined) areaCounts[m.area]++; });
      }
      lines.push([
        safe(s.studentCode), safe(s.scenarioNum), safe(s.startTime), safe(s.lastUpdateTime),
        safe(s.turnCount), safe((s.areasReached || []).join(",")), safe(s.isComplete ? "완료" : "진행중"),
        safe(s.totalTokens?.input || 0), safe(s.totalTokens?.output || 0),
        safe(msgs.length), safe(userMsgs.length), safe(aiMsgs.length),
        safe(areaCounts[1]), safe(areaCounts[2]), safe(areaCounts[3]), safe(areaCounts[4])
      ].join(","));
    });
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
    a.download = `reflection-summary-${new Date().toISOString().split("T")[0]}.csv`; a.click();
  };

  const c = { bg: "#F7F6F3", card: "#FFFFFF", pri: "#2D5A41", priL: "#E8F0EB", priM: "#4A7C5E", acc: "#C4956A", txt: "#2C2C2C", txM: "#6B6B6B", txL: "#999", bdr: "#E5E2DC", sh: "0 1px 3px rgba(0,0,0,0.06)", shM: "0 4px 12px rgba(0,0,0,0.08)" };

  // 스트리밍 텍스트에서도 태그 제거
  const cleanStreamingText = (text) => {
    return text
      .replace(/\[AREA:\d\]/g, "")
      .replace(/\[COMPLETE\]/g, "")
      .replace(/\[TIME:\d+:\d+\]/g, "")
      .trim();
  };

  // ─── LOGIN ───
  if (phase === "login") {
    return (<>
      <Head><title>시뮬레이션 성찰 AI</title><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" /></Head>
      <div style={{ minHeight: "100vh", background: c.bg, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Apple SD Gothic Neo','Malgun Gothic',sans-serif", padding: 20 }}>
        <div style={{ width: "100%", maxWidth: 440, background: c.card, borderRadius: 16, padding: "40px 32px", boxShadow: c.shM, border: `1px solid ${c.bdr}` }}>
          <div style={{ textAlign: "center", marginBottom: 32 }}>
            <div style={{ width: 56, height: 56, borderRadius: 14, background: c.priL, display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 16px", fontSize: 28 }}>💬</div>
            <h1 style={{ fontSize: 22, fontWeight: 700, color: c.txt, margin: "0 0 6px" }}>시뮬레이션 성찰 AI</h1>
            <p style={{ fontSize: 14, color: c.txM, margin: 0 }}>역가르침 성찰 활동</p>
          </div>
          <div style={{ marginBottom: 20 }}>
            <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: c.txt, marginBottom: 6 }}>참여자 코드</label>
            <input type="text" value={studentCode} onChange={e => { const v = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""); if (v.length <= 3) setStudentCode(v) }} placeholder="예: P01"
              style={{ width: "100%", padding: "12px 14px", border: `1.5px solid ${c.bdr}`, borderRadius: 10, fontSize: 15, color: c.txt, background: c.bg, outline: "none", boxSizing: "border-box", letterSpacing: "2px", fontWeight: 600 }} />
            <p style={{ fontSize: 12, color: c.txM, margin: "6px 0 0" }}>OT에서 배정받은 코드를 입력하세요 (예: P01, P02 ...)</p>
          </div>
          <div style={{ marginBottom: 28 }}>
            <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: c.txt, marginBottom: 8 }}>방금 마친 시나리오</label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {[1, 2, 3, 4].map(n => (<button key={n} onClick={() => setScenarioNum(n)} style={{ padding: 12, border: `1.5px solid ${scenarioNum === n ? c.pri : c.bdr}`, borderRadius: 10, background: scenarioNum === n ? c.priL : c.card, color: scenarioNum === n ? c.pri : c.txM, fontWeight: scenarioNum === n ? 700 : 500, fontSize: 14, cursor: "pointer" }}>시나리오 {n}</button>))}
            </div>
          </div>
          <button onClick={startChat} disabled={!studentCode.trim() || !scenarioNum} style={{ width: "100%", padding: 14, border: "none", borderRadius: 10, background: (!studentCode.trim() || !scenarioNum) ? c.bdr : c.pri, color: (!studentCode.trim() || !scenarioNum) ? c.txL : "#fff", fontSize: 15, fontWeight: 700, cursor: (!studentCode.trim() || !scenarioNum) ? "default" : "pointer" }}>성찰 활동 시작하기</button>
          <div style={{ textAlign: "center", marginTop: 20 }}><button onClick={() => setPhase("admin")} style={{ background: "none", border: "none", color: c.txL, fontSize: 12, cursor: "pointer", textDecoration: "underline" }}>관리자</button></div>
        </div>
      </div>
    </>);
  }

  // ─── ADMIN ───
  if (phase === "admin") {
    return (<>
      <Head><title>관리자 — 대화 로그</title></Head>
      <div style={{ minHeight: "100vh", background: c.bg, fontFamily: "'Apple SD Gothic Neo','Malgun Gothic',sans-serif", padding: 24 }}>
        <div style={{ maxWidth: 900, margin: "0 auto" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
            <h1 style={{ fontSize: 20, fontWeight: 700, color: c.txt, margin: 0 }}>📊 관리자 — 대화 로그</h1>
            <button onClick={() => { setPhase("login"); setAdminAuth(false); setAdminPw("") }} style={{ padding: "8px 16px", background: c.card, color: c.txt, border: `1px solid ${c.bdr}`, borderRadius: 8, fontSize: 13, cursor: "pointer" }}>돌아가기</button>
          </div>
          {!adminAuth ? (
            <div style={{ maxWidth: 360, margin: "60px auto", background: c.card, borderRadius: 12, padding: "32px 24px", border: `1px solid ${c.bdr}`, boxShadow: c.shM }}>
              <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: c.txt, marginBottom: 6 }}>관리자 비밀번호</label>
              <input type="password" value={adminPw} onChange={e => setAdminPw(e.target.value)} onKeyDown={e => { if (e.key === "Enter") loadSessions() }} placeholder="비밀번호 입력"
                style={{ width: "100%", padding: "12px 14px", border: `1.5px solid ${c.bdr}`, borderRadius: 10, fontSize: 15, color: c.txt, background: c.bg, outline: "none", boxSizing: "border-box", marginBottom: 16 }} />
              <button onClick={loadSessions} style={{ width: "100%", padding: 12, background: c.pri, color: "#fff", border: "none", borderRadius: 10, fontSize: 14, fontWeight: 600, cursor: "pointer" }}>로그인</button>
            </div>
          ) : (
            <>
              <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
                <button onClick={exportCSV} style={{ padding: "8px 16px", background: c.pri, color: "#fff", border: "none", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>📝 대화 CSV (메시지별)</button>
                <button onClick={exportSummaryCSV} style={{ padding: "8px 16px", background: c.priM, color: "#fff", border: "none", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>📊 요약 CSV (세션별)</button>
                <button onClick={loadSessions} style={{ padding: "8px 16px", background: c.card, color: c.txt, border: `1px solid ${c.bdr}`, borderRadius: 8, fontSize: 13, cursor: "pointer" }}>새로고침</button>
                <span style={{ fontSize: 13, color: c.txM, alignSelf: "center" }}>총 {sessions.length}건</span>
              </div>
              {sessions.length === 0 ? (<div style={{ textAlign: "center", padding: 60, color: c.txM }}>아직 저장된 대화가 없습니다.</div>) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  {sessions.map((s, i) => {
                    const msgs = s.messages || [];
                    const userMsgCount = msgs.filter(m => m.role === "user").length;
                    const aiMsgCount = msgs.filter(m => m.role === "assistant").length;
                    return (<div key={i} style={{ background: c.card, borderRadius: 12, padding: "16px 20px", border: `1px solid ${c.bdr}`, boxShadow: c.sh }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                        <div style={{ display: "flex", gap: 12, alignItems: "center" }}><span style={{ fontWeight: 700, fontSize: 15, color: c.pri }}>{s.studentCode}</span><span style={{ fontSize: 13, color: c.txM, background: c.priL, padding: "2px 8px", borderRadius: 6 }}>시나리오 {s.scenarioNum}</span></div>
                        <span style={{ fontSize: 12, fontWeight: 600, padding: "3px 10px", borderRadius: 20, background: s.isComplete ? "#E8F5E9" : "#FFF3E0", color: s.isComplete ? "#2E7D32" : "#E65100" }}>{s.isComplete ? "✓ 완료" : "진행중"}</span>
                      </div>
                      <div style={{ display: "flex", gap: 16, fontSize: 13, color: c.txM, flexWrap: "wrap" }}>
                        <span>턴: <b style={{ color: c.txt }}>{s.turnCount}</b></span>
                        <span>영역: <b style={{ color: c.txt }}>{(s.areasReached || []).join(",")}</b></span>
                        <span>학생: <b style={{ color: c.txt }}>{userMsgCount}회</b></span>
                        <span>AI: <b style={{ color: c.txt }}>{aiMsgCount}회</b></span>
                        <span>토큰: <b style={{ color: c.txt }}>{(s.totalTokens?.input || 0) + (s.totalTokens?.output || 0)}</b></span>
                      </div>
                    </div>);
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </>);
  }

  // ─── COMPLETE ───
  if (phase === "complete") {
    return (<>
      <Head><title>성찰 완료</title></Head>
      <div style={{ minHeight: "100vh", background: c.bg, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Apple SD Gothic Neo','Malgun Gothic',sans-serif", padding: 20 }}>
        <div style={{ width: "100%", maxWidth: 440, background: c.card, borderRadius: 16, padding: "48px 32px", boxShadow: c.shM, textAlign: "center", border: `1px solid ${c.bdr}` }}>
          <div style={{ width: 64, height: 64, borderRadius: 16, background: "#E8F5E9", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 20px", fontSize: 32 }}>✅</div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: c.txt, marginBottom: 8 }}>성찰 활동 완료!</h1>
          <p style={{ fontSize: 14, color: c.txM, lineHeight: 1.6, marginBottom: 24 }}>4개 영역 모두 성찰을 마쳤습니다.<br />대화 내용은 자동 저장되었습니다.</p>
          <div style={{ background: c.bg, borderRadius: 12, padding: "16px 20px", marginBottom: 24, border: `1px solid ${c.bdr}` }}>
            <div style={{ display: "flex", justifyContent: "space-around", fontSize: 13 }}>
              <div><div style={{ color: c.txM, marginBottom: 4 }}>대화 턴</div><div style={{ fontWeight: 700, fontSize: 18, color: c.pri }}>{turnCount}</div></div>
              <div><div style={{ color: c.txM, marginBottom: 4 }}>소요 시간</div><div style={{ fontWeight: 700, fontSize: 18, color: c.pri }}>{formatTime(elapsedSeconds)}</div></div>
              <div><div style={{ color: c.txM, marginBottom: 4 }}>도달 영역</div><div style={{ fontWeight: 700, fontSize: 18, color: c.pri }}>4/4</div></div>
            </div>
          </div>
          <p style={{ fontSize: 13, color: c.txM }}>이 창을 닫아도 됩니다.</p>
        </div>
      </div>
    </>);
  }

  // ─── CHAT ───
  return (<>
    <Head><title>성찰 AI — {studentCode}</title><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" /></Head>
    <div style={{ height: "100vh", display: "flex", flexDirection: "column", background: c.bg, fontFamily: "'Apple SD Gothic Neo','Malgun Gothic',sans-serif" }}>
      <div style={{ background: c.card, borderBottom: `1px solid ${c.bdr}`, padding: "12px 20px", boxShadow: c.sh, flexShrink: 0 }}>
        <div style={{ maxWidth: 720, margin: "0 auto", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ width: 36, height: 36, borderRadius: 10, background: c.priL, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18 }}>💬</div>
            <div><div style={{ fontSize: 14, fontWeight: 700, color: c.txt }}>역가르침 성찰 AI</div><div style={{ fontSize: 11, color: c.txM }}>{studentCode} · 시나리오 {scenarioNum}</div></div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 12, color: elapsedSeconds >= TIMER_END ? "#C62828" : elapsedSeconds >= TIMER_WARNING ? c.acc : c.txM }}>
            <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: elapsedSeconds >= TIMER_WARNING ? 700 : 400 }}>⏱ {formatTime(elapsedSeconds)}</span>
            <span style={{ color: c.txM }}>턴 {turnCount}</span>
          </div>
        </div>
      </div>
      <div style={{ background: c.card, borderBottom: `1px solid ${c.bdr}`, padding: "10px 20px", flexShrink: 0 }}>
        <div style={{ maxWidth: 720, margin: "0 auto", display: "flex", gap: 6 }}>
          {AREAS.map(area => {
            const isAct = currentArea === area.id, isR = areasReached.has(area.id);
            return (<div key={area.id} style={{ flex: 1, padding: "8px 0", borderRadius: 8, textAlign: "center", background: isAct ? c.priL : isR ? "#F0F7F2" : c.bg, border: `1.5px solid ${isAct ? c.pri : isR ? "#C8DEC8" : c.bdr}` }}>
              <div style={{ fontSize: 14, marginBottom: 2 }}>{area.icon}</div>
              <div style={{ fontSize: 11, fontWeight: isAct ? 700 : 500, color: isAct ? c.pri : isR ? c.priM : c.txL }}>{area.name}</div>
            </div>);
          })}
        </div>
      </div>
      <div style={{ flex: 1, overflow: "auto", padding: "16px 20px" }}>
        <div style={{ maxWidth: 720, margin: "0 auto", display: "flex", flexDirection: "column", gap: 12 }}>
          {messages.map((msg, i) => {
            const isU = msg.role === "user"; const prev = messages[i - 1]; const showBadge = !isU && msg.area && (!prev || prev.area !== msg.area);
            return (<div key={i}>
              {showBadge && (<div style={{ textAlign: "center", margin: "8px 0 12px" }}><span style={{ fontSize: 12, fontWeight: 600, color: c.pri, background: c.priL, padding: "4px 14px", borderRadius: 20, border: "1px solid #C8DEC8" }}>{AREAS.find(a => a.id === msg.area)?.icon} 영역 {msg.area}: {AREAS.find(a => a.id === msg.area)?.name}</span></div>)}
              <div style={{ display: "flex", justifyContent: isU ? "flex-end" : "flex-start", alignItems: "flex-end", gap: 8 }}>
                {!isU && <div style={{ width: 32, height: 32, borderRadius: 10, background: c.priL, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, flexShrink: 0 }}>🧑‍🎓</div>}
                <div style={{ maxWidth: "75%", padding: "12px 16px", borderRadius: isU ? "16px 16px 4px 16px" : "16px 16px 16px 4px", background: isU ? c.pri : c.card, color: isU ? "#fff" : c.txt, fontSize: 14, lineHeight: 1.65, boxShadow: c.sh, border: isU ? "none" : `1px solid ${c.bdr}`, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{isU ? msg.content : renderBold(msg.content)}</div>
              </div>
            </div>);
          })}
          {/* 스트리밍 중 실시간 텍스트 표시 */}
          {isLoading && streamingText && (
            <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
              <div style={{ width: 32, height: 32, borderRadius: 10, background: c.priL, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, flexShrink: 0 }}>🧑‍🎓</div>
              <div style={{ maxWidth: "75%", padding: "12px 16px", borderRadius: "16px 16px 16px 4px", background: c.card, color: c.txt, fontSize: 14, lineHeight: 1.65, boxShadow: c.sh, border: `1px solid ${c.bdr}`, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                {renderBold(cleanStreamingText(streamingText))}
                <span style={{ display: "inline-block", width: 2, height: 16, background: c.pri, marginLeft: 2, animation: "blink 1s step-end infinite", verticalAlign: "text-bottom" }} />
              </div>
            </div>
          )}
          {/* 스트리밍 전 로딩 인디케이터 */}
          {isLoading && !streamingText && (
            <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
              <div style={{ width: 32, height: 32, borderRadius: 10, background: c.priL, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16 }}>🧑‍🎓</div>
              <div style={{ padding: "14px 18px", borderRadius: "16px 16px 16px 4px", background: c.card, border: `1px solid ${c.bdr}`, boxShadow: c.sh }}>
                <div style={{ display: "flex", gap: 4 }}>{[0, 1, 2].map(j => <div key={j} style={{ width: 7, height: 7, borderRadius: "50%", background: c.txL, animation: "bounce 1.2s infinite", animationDelay: `${j * 0.15}s` }} />)}</div>
              </div>
            </div>
          )}
          {error && (<div style={{ textAlign: "center", padding: "12px 16px", background: "#FFF5F5", border: "1px solid #FFD0D0", borderRadius: 10, fontSize: 13, color: "#C62828" }}>오류: {error}<br /><button onClick={() => setError(null)} style={{ marginTop: 6, padding: "4px 12px", background: "#C62828", color: "#fff", border: "none", borderRadius: 6, fontSize: 12, cursor: "pointer" }}>닫기</button></div>)}
          <div ref={chatEndRef} />
        </div>
      </div>
      <div style={{ background: c.card, borderTop: `1px solid ${c.bdr}`, padding: "12px 20px 16px", flexShrink: 0 }}>
        <div style={{ maxWidth: 720, margin: "0 auto" }}>
          {isComplete ? (<div style={{ textAlign: "center", padding: 12, color: c.pri, fontSize: 14, fontWeight: 600 }}>✅ 4개 영역 성찰이 모두 완료되었습니다!</div>
          ) : elapsedSeconds >= TIMER_WARNING && elapsedSeconds < TIMER_END ? (<div style={{ textAlign: "center", padding: "6px 12px", color: c.acc, fontSize: 13, fontWeight: 600, marginBottom: 8 }}>⏰ 35분이 경과했습니다. 남은 영역을 마무리해 주세요.</div>
          ) : elapsedSeconds >= TIMER_END ? (<div style={{ textAlign: "center", padding: "6px 12px", color: "#C62828", fontSize: 13, fontWeight: 600, marginBottom: 8 }}>⏰ 40분이 경과했습니다. 성찰 활동을 마무리해 주세요.</div>) : null}
          <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
            <textarea ref={inputRef} value={inputText} onChange={e => setInputText(e.target.value)} onKeyDown={handleKeyDown}
              placeholder={isComplete ? "성찰이 완료되었습니다" : "시뮬레이션에서 경험한 것을 AI에게 가르쳐 주세요..."} disabled={isLoading || isComplete} rows={1}
              style={{ flex: 1, padding: "12px 14px", border: `1.5px solid ${c.bdr}`, borderRadius: 12, fontSize: 14, color: c.txt, background: isComplete ? "#F5F5F5" : c.bg, outline: "none", resize: "none", lineHeight: 1.5, boxSizing: "border-box", minHeight: 44, maxHeight: 120 }}
              onInput={e => { e.target.style.height = "auto"; e.target.style.height = Math.min(e.target.scrollHeight, 120) + "px" }} />
            <button onClick={sendMessage} disabled={!inputText.trim() || isLoading || isComplete}
              style={{ width: 44, height: 44, borderRadius: 12, border: "none", background: (!inputText.trim() || isLoading || isComplete) ? c.bdr : c.pri, color: "#fff", fontSize: 18, cursor: (!inputText.trim() || isLoading || isComplete) ? "default" : "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>↑</button>
          </div>
        </div>
      </div>
      <style jsx global>{`
        @keyframes bounce{0%,60%,100%{transform:translateY(0)}30%{transform:translateY(-5px)}}
        @keyframes blink{0%,100%{opacity:1}50%{opacity:0}}
      `}</style>
    </div>
  </>);
}
