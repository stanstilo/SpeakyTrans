import { ArrowRight, Clapperboard, Languages, Search, Sparkles } from "lucide-react";
import { useState } from "react";
import { getMontageDuration, templateCategories, templates, type TemplateCategory, type VideoTemplate } from "../lib/templates";
import { TemplatePreview } from "./TemplatePreview";

type Props = {
  onChooseTemplate: (template: VideoTemplate) => void;
};

function TemplateCard({ template, onChoose }: { template: VideoTemplate; onChoose: () => void }) {
  const [playing, setPlaying] = useState(false);
  return (
    <article className="template-card" onPointerEnter={() => setPlaying(true)} onPointerLeave={() => setPlaying(false)} onFocus={() => setPlaying(true)} onBlur={() => setPlaying(false)}>
      <div className="template-art">
        <TemplatePreview template={template} playing={playing} />
        <span className="template-category-badge">{template.aspect}</span>
      </div>
      <div className="template-card-content">
        <h2>{template.name}</h2>
        <p>{template.description}</p>
        <div className="template-card-meta">
          {template.kind === "montage"
            ? <><span>{template.slots.length} clips or photos</span><span>{Math.round(getMontageDuration(template))} sec</span></>
            : <><span>1 video, any length</span><span>{template.bilingual ? "2 languages" : "Auto captions"}</span></>}
        </div>
        <button type="button" className="template-use-button" onClick={onChoose} aria-label={`Use ${template.name} template`}>
          <span>Use template</span><ArrowRight size={14} />
        </button>
      </div>
    </article>
  );
}

export function TemplatesPage({ onChooseTemplate }: Props) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<TemplateCategory>("All");
  const normalizedQuery = query.trim().toLowerCase();
  const matches = templates.filter((template) => (category === "All" || template.category === category)
    && (!normalizedQuery || `${template.name} ${template.category} ${template.description}`.toLowerCase().includes(normalizedQuery)));
  const groups = [
    { kind: "montage", title: "From clips and photos", note: "Cut to the beat, with titles, transitions and music.", icon: <Clapperboard size={14} /> },
    { kind: "talk", title: "For talking videos", note: "Keeps your whole video and adds titles and captions.", icon: <Languages size={14} /> },
  ].map((group) => ({ ...group, items: matches.filter((template) => template.kind === group.kind) })).filter((group) => group.items.length);

  return (
    <section className="route-page templates-page" aria-labelledby="templates-page-title">
      <header className="route-page-header">
        <div>
          <div className="eyebrow page-eyebrow"><span className="eyebrow-mark"><Sparkles size={12} /></span> A HEAD START FOR YOUR NEXT CLIP</div>
          <h1 id="templates-page-title">Templates</h1>
          <p>Pick a look, add your clips and words, and get a finished video you can still edit.</p>
        </div>
      </header>

      <div className="template-discovery">
        <label className="template-search">
          <Search size={16} aria-hidden="true" />
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search templates" aria-label="Search templates" />
          {query && <button type="button" onClick={() => setQuery("")} aria-label="Clear template search">×</button>}
        </label>
        <span className="template-result-count" aria-live="polite">{matches.length} {matches.length === 1 ? "template" : "templates"}</span>
      </div>

      <div className="template-category-list" role="group" aria-label="Filter templates by category">
        {templateCategories.map((option) => (
          <button type="button" key={option} className={`template-category-chip${category === option ? " active" : ""}`} onClick={() => setCategory(option)} aria-pressed={category === option}>{option}</button>
        ))}
      </div>

      {groups.map((group) => (
        <section className="template-group" key={group.kind} aria-label={group.title}>
          <div className="template-group-heading"><h2>{group.icon} {group.title}</h2><p>{group.note}</p></div>
          <div className="template-grid">
            {group.items.map((template) => <TemplateCard key={template.id} template={template} onChoose={() => onChooseTemplate(template)} />)}
          </div>
        </section>
      ))}
      {!groups.length && (
        <div className="template-no-results" role="status">
          <Search size={18} />
          <strong>No templates found</strong>
          <span>Try another search or choose a different category.</span>
          <button type="button" onClick={() => { setQuery(""); setCategory("All"); }}>Clear filters</button>
        </div>
      )}
    </section>
  );
}
