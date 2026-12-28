import { useState } from "react";
import { Check, LoaderCircle, Sparkles } from "lucide-react";
import { requestEditorAgentPlan, type EditorAgentAction, type EditorAgentContext, type EditorAgentPlan } from "../lib/editorAgent";

type Props = {
  context: EditorAgentContext;
  /** Why edits cannot be planned or applied right now; empty when they can. */
  disabledReason: string;
  onApply: (actions: EditorAgentAction[]) => void;
};

function describeAction(action: EditorAgentAction) {
  if (action.type === "color") return `Adjust color: ${Object.entries(action.values).map(([key, value]) => `${key} ${value}`).join(", ")}`;
  if (action.type === "effect") return `${action.enabled ? "Enable" : "Disable"} ${action.id.replace(/-/g, " ")} effect`;
  if (action.type === "add-title") return `Add title “${action.text}” from ${action.start.toFixed(1)}s to ${action.end.toFixed(1)}s`;
  return `Add caption “${action.text}” from ${action.start.toFixed(1)}s to ${action.end.toFixed(1)}s`;
}

export function EditorAgent({ context, disabledReason, onApply }: Props) {
  const disabled = disabledReason !== "";
  const [instruction, setInstruction] = useState("");
  const [plan, setPlan] = useState<EditorAgentPlan | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function createPlan() {
    setLoading(true);
    setError("");
    setPlan(null);
    try {
      const result = await requestEditorAgentPlan(instruction.trim(), context);
      if (!Array.isArray(result.actions)) throw new Error("The edit agent returned an invalid plan.");
      setPlan(result);
      if (!result.actions.length && !result.summary) setError("The edit agent did not find supported edits for that instruction.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create an edit plan.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="editor-agent" aria-labelledby="editor-agent-heading">
      <div className="section-heading">
        <span className="section-icon coral"><Sparkles size={15} /></span>
        <div><h3 id="editor-agent-heading">AI edit assistant</h3><p>Turn editing instructions into changes on this project.</p></div>
      </div>
      <label className="field-label" htmlFor="editor-agent-instruction">What would you like to change?</label>
      <textarea
        id="editor-agent-instruction"
        className="editor-agent-instruction"
        maxLength={1200}
        value={instruction}
        disabled={loading}
        aria-describedby={disabled ? "editor-agent-disabled-reason" : undefined}
        placeholder="For example: Warm up the image, add a title at the beginning, and enable a subtle vignette."
        onChange={(event) => setInstruction(event.target.value)}
      />
      <button type="button" className="voice-track-button editor-agent-submit" onClick={() => void createPlan()} disabled={disabled || loading || !instruction.trim()}>
        {loading ? <LoaderCircle size={13} className="ai-voice-spinner" /> : <Sparkles size={13} />}
        {loading ? "Planning edits…" : "Create edit plan"}
      </button>
      {disabled && <p id="editor-agent-disabled-reason" className="ai-media-progress" role="status">{disabledReason}</p>}
     <p className="editor-agent-privacy">Send for review</p>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {plan && (
        <div className="editor-agent-plan">
          <strong>Plan</strong>
          {plan.summary && <p>{plan.summary}</p>}
          {plan.actions.length > 0 ? (
            <ol>{plan.actions.map((action, index) => <li key={`${action.type}-${index}`}>{describeAction(action)}</li>)}</ol>
          ) : <p>No supported changes were proposed.</p>}
          <button type="button" className="setting-action-button" disabled={!plan.actions.length || disabled} onClick={() => {
            onApply(plan.actions);
            setPlan(null);
          }}><Check size={12} /> Apply edits to timeline</button>
        </div>
      )}
    </section>
  );
}
