import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Bot,
  LoaderCircle,
  Send,
  Sparkles,
  Trash2,
  UserRound,
} from "lucide-react";
import Card from "../components/common/Card.jsx";
import PageHeader from "../components/common/PageHeader.jsx";
import { useAuth } from "../hooks/useAuth.js";
import { getApiErrorMessage } from "../services/inventoryApi.js";
import {
  getAssistantStatus,
  sendAssistantMessage,
} from "../services/assistantApi.js";

const SUGGESTED_QUESTIONS = [
  "Which products have low stock?",
  "What are my best-selling products?",
  "Summarize my recent sales performance.",
  "Which products have declining sales?",
  "What inventory issues require attention?",
  "Explain my business performance.",
];

function messageId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function AIAssistantPage({ page }) {
  const { businessId, businesses = [] } = useAuth();
  const business = businesses.find(
    (workspace) => workspace.business_id === businessId,
  );
  const [statusState, setStatusState] = useState({
    businessId: null,
    integration: null,
    error: "",
  });
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const conversationRef = useRef(null);
  const submissionRef = useRef(false);

  useEffect(() => {
    let active = true;
    if (!businessId)
      return () => {
        active = false;
      };

    getAssistantStatus(businessId)
      .then((status) => {
        if (active) {
          setStatusState({ businessId, integration: status, error: "" });
        }
      })
      .catch((error) => {
        if (active) {
          setStatusState({
            businessId,
            integration: null,
            error: getApiErrorMessage(error),
          });
        }
      });

    return () => {
      active = false;
    };
  }, [businessId]);

  const statusMatchesBusiness = statusState.businessId === businessId;
  const statusLoading = Boolean(businessId) && !statusMatchesBusiness;
  const integration = statusMatchesBusiness ? statusState.integration : null;
  const statusError = statusMatchesBusiness ? statusState.error : "";

  useEffect(() => {
    if (conversationRef.current) {
      conversationRef.current.scrollTop = conversationRef.current.scrollHeight;
    }
  }, [messages, sending]);

  async function submitQuestion(event) {
    event.preventDefault();
    const trimmedQuestion = question.trim();
    if (
      !trimmedQuestion ||
      sending ||
      submissionRef.current ||
      !integration?.available ||
      !businessId
    )
      return;

    submissionRef.current = true;
    const history = messages.slice(-3).map(({ role, content }) => ({
      role,
      content: content.slice(-300),
    }));
    setMessages((current) => [
      ...current,
      { id: messageId(), role: "user", content: trimmedQuestion },
    ]);
    setQuestion("");
    setSendError("");
    setSending(true);

    try {
      const result = await sendAssistantMessage(
        businessId,
        trimmedQuestion,
        history,
      );
      setMessages((current) => [
        ...current,
        {
          id: messageId(),
          role: "assistant",
          content: result.answer,
          fallbackUsed: result.fallbackUsed === true,
        },
      ]);
    } catch (error) {
      setSendError(getApiErrorMessage(error));
    } finally {
      submissionRef.current = false;
      setSending(false);
    }
  }

  function clearConversation() {
    setMessages([]);
    setQuestion("");
    setSendError("");
  }

  const unavailableMessage =
    integration?.status === "not_configured"
      ? integration.fallbackConfigured
        ? "IBM watsonx.ai is not configured. Answers will automatically use the OpenAI fallback."
        : "IBM watsonx.ai is not configured."
      : integration?.status === "misconfigured"
        ? integration.fallbackConfigured
          ? "IBM watsonx.ai configuration is incomplete. Answers will automatically use the OpenAI fallback."
          : "IBM watsonx.ai configuration is incomplete. Set WATSONX_API_URL, WATSONX_API_KEY, WATSONX_PROJECT_ID, and WATSONX_MODEL_ID, or configure the OpenAI fallback."
        : "";

  return (
    <div className="space-y-6">
      <PageHeader
        description="Ask questions about your inventory, completed sales, alerts, and available forecasts."
        icon={page.icon}
        title={page.title}
      />

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
              <Bot aria-hidden="true" size={21} />
            </span>
            <div>
              <h2 className="font-semibold text-slate-900">
                Business conversation
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {business?.business_name
                  ? `Using ${business.business_name}`
                  : "Using your authorized workspace"}
              </p>
            </div>
          </div>
          <button
            className="inline-flex min-h-9 items-center justify-center gap-2 rounded-control border border-border px-3 text-sm text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-70"
            disabled={messages.length === 0 || sending}
            onClick={clearConversation}
            type="button"
          >
            <Trash2 aria-hidden="true" size={15} />
            Clear conversation
          </button>
        </div>

        {(statusLoading ||
          statusError ||
          unavailableMessage ||
          !businessId) && (
          <div className="px-5 pt-4 sm:px-6">
            {statusLoading && (
              <p
                className="flex items-center gap-2 rounded-control border border-border bg-slate-50 px-4 py-3 text-sm text-slate-700"
                role="status"
              >
                <LoaderCircle
                  aria-hidden="true"
                  className="animate-spin"
                  size={16}
                />
                Checking AI assistant availability…
              </p>
            )}
            {statusError && (
              <p
                className="flex items-start gap-2 rounded-control border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
                role="alert"
              >
                <AlertCircle
                  aria-hidden="true"
                  className="mt-0.5 shrink-0"
                  size={16}
                />
                {statusError}
              </p>
            )}
            {unavailableMessage && !statusLoading && !statusError && (
              <p
                className="flex items-start gap-2 rounded-control border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-800"
                role="status"
              >
                <AlertCircle
                  aria-hidden="true"
                  className="mt-0.5 shrink-0"
                  size={16}
                />
                {unavailableMessage}
              </p>
            )}
            {!businessId && (
              <p
                className="rounded-control border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"
                role="status"
              >
                Sign in and select an authorized business workspace to use the
                assistant.
              </p>
            )}
          </div>
        )}

        <div
          aria-label="Conversation"
          aria-live="polite"
          className="h-[min(48vh,440px)] min-h-64 space-y-4 overflow-y-auto px-5 py-5 sm:px-6"
          ref={conversationRef}
          role="log"
        >
          {messages.length === 0 ? (
            <div className="flex min-h-full flex-col items-center justify-center text-center">
              <span className="flex size-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
                <Sparkles aria-hidden="true" size={23} />
              </span>
              <h3 className="mt-4 text-base font-semibold text-slate-900">
                What would you like to understand?
              </h3>
              <p className="mt-1 max-w-md text-sm leading-6 text-slate-600">
                Answers use your workspace’s retrieved business data. Missing or
                unavailable information will be called out.
              </p>
            </div>
          ) : (
            messages.map((message) => {
              const isAssistant = message.role === "assistant";
              return (
                <div
                  className={`flex items-start gap-3 ${isAssistant ? "" : "flex-row-reverse"}`}
                  key={message.id}
                >
                  <span
                    className={`flex size-8 shrink-0 items-center justify-center rounded-full ${
                      isAssistant
                        ? "bg-brand-50 text-brand-700"
                        : "bg-slate-100 text-slate-700"
                    }`}
                  >
                    {isAssistant ? (
                      <Bot aria-hidden="true" size={16} />
                    ) : (
                      <UserRound aria-hidden="true" size={16} />
                    )}
                  </span>
                  <div
                    className={`max-w-[85%] ${
                      isAssistant
                        ? ""
                        : "rounded-2xl rounded-tr-sm bg-brand-600 px-4 py-3 text-sm leading-6 text-white"
                    }`}
                  >
                    <p
                      className={`whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm leading-6 ${
                        isAssistant
                          ? "rounded-tl-sm bg-slate-100 text-slate-700"
                          : ""
                      }`}
                    >
                      {message.content}
                    </p>
                    {isAssistant && message.fallbackUsed && (
                      <p className="px-4 pb-2 text-[11px] text-slate-600">
                        Answered using OpenAI fallback.
                      </p>
                    )}
                  </div>
                </div>
              );
            })
          )}
          {sending && (
            <div
              className="flex items-center gap-3 text-sm text-slate-600"
              role="status"
            >
              <span className="flex size-8 items-center justify-center rounded-full bg-brand-50 text-brand-700">
                <Bot aria-hidden="true" size={16} />
              </span>
              <span className="flex items-center gap-2">
                <LoaderCircle
                  aria-hidden="true"
                  className="animate-spin"
                  size={15}
                />
                Reviewing business data…
              </span>
            </div>
          )}
        </div>

        {sendError && (
          <p
            className="mx-5 mb-4 rounded-control border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 sm:mx-6"
            role="alert"
          >
            {sendError}
          </p>
        )}

        <div className="border-t border-border px-5 py-4 sm:px-6">
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-600">
            Suggested questions
          </p>
          <div className="mb-4 flex flex-wrap gap-2">
            {SUGGESTED_QUESTIONS.map((suggestion) => (
              <button
                className="rounded-full border border-border px-3 py-1.5 text-left text-xs text-slate-700 transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-800 disabled:cursor-not-allowed"
                disabled={!integration?.available || sending}
                key={suggestion}
                onClick={() => setQuestion(suggestion)}
                type="button"
              >
                {suggestion}
              </button>
            ))}
          </div>
          <form className="flex items-end gap-3" onSubmit={submitQuestion}>
            <label className="sr-only" htmlFor="assistant-question">
              Ask a business question
            </label>
            <textarea
              className="min-h-12 flex-1 resize-y rounded-xl border border-border bg-white px-4 py-3 text-sm text-slate-900 outline-none placeholder:text-slate-500 focus:border-brand-400 focus:ring-2 focus:ring-brand-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:opacity-100"
              disabled={!integration?.available || statusLoading || sending}
              id="assistant-question"
              maxLength={1000}
              onChange={(event) => setQuestion(event.target.value)}
              placeholder="Ask about your business…"
              rows={2}
              value={question}
            />
            <button
              aria-label={sending ? "Generating answer" : "Send question"}
              className="inline-flex size-12 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white transition-colors hover:bg-brand-500 disabled:cursor-not-allowed disabled:opacity-70"
              disabled={
                !integration?.available ||
                statusLoading ||
                sending ||
                !question.trim()
              }
              type="submit"
            >
              {sending ? (
                <LoaderCircle
                  aria-hidden="true"
                  className="animate-spin"
                  size={18}
                />
              ) : (
                <Send aria-hidden="true" size={18} />
              )}
            </button>
          </form>

          <p className="mt-2 text-right text-[11px] text-slate-500">
            {integration?.primaryAvailable
              ? integration?.fallbackConfigured
              : "Your question and summarized workspace facts are sent to OpenAI because IBM watsonx.ai is unavailable. Verify generated answers before acting."}
          </p>
          {integration?.primaryAvailable &&
            integration?.fallbackStatus === "not_configured" && (
              <p className="mt-1 text-right text-[11px] text-slate-500">
                OpenAI fallback is not configured; IBM remains primary.
              </p>
            )}
          {integration?.primaryAvailable &&
            integration?.fallbackStatus === "misconfigured" && (
              <p className="mt-1 text-right text-[11px] text-slate-500">
                OpenAI fallback is unavailable; IBM remains primary.
              </p>
            )}
        </div>
      </Card>
    </div>
  );
}

export default AIAssistantPage;
