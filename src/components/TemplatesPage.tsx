import { ArrowRight, Captions, Search, Sparkles } from "lucide-react";
import { useState } from "react";
import { templateCategories, templates, type TemplatePreset, type TemplateCategory } from "../lib/templates";

type Props = {
  onUseTemplate: (template: TemplatePreset) => void;
};

export function TemplatesPage({ onUseTemplate }: Props) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<TemplateCategory>("All");
  const normalizedQuery = query.trim().toLowerCase();
  const filteredTemplates = templates.filter((template) => {
    const matchesCategory = category === "All" || template.category === category;
    const matchesQuery = !normalizedQuery
      || `${template.name} ${template.category} ${template.description}`.toLowerCase().includes(normalizedQuery);
    return matchesCategory && matchesQuery;
  });

  return (
    <section className="route-page templates-page" aria-labelledby="templates-page-title">
      <header className="route-page-header">
        <div>
          <div className="eyebrow page-eyebrow"><span className="eyebrow-mark"><Sparkles size={12} /></span> A HEAD START FOR YOUR NEXT CLIP</div>
          <h1 id="templates-page-title">Templates</h1>
          <p>Find a visual direction, apply it, then fine-tune your captions in Studio.</p>
        </div>
        <div className="template-library-count"><strong>{templates.length}</strong><span>original presets</span></div>
      </header>

      <div className="template-discovery">
        <label className="template-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search templates, moods, or use cases"
            aria-label="Search templates"
          />
          {query && <button type="button" onClick={() => setQuery("")} aria-label="Clear template search">×</button>}
        </label>
        <span className="template-result-count" aria-live="polite">
          {filteredTemplates.length} {filteredTemplates.length === 1 ? "template" : "templates"}
        </span>
      </div>

      <div className="template-category-list" role="group" aria-label="Filter templates by category">
        {templateCategories.map((option) => (
          <button
            type="button"
            key={option}
            className={`template-category-chip${category === option ? " active" : ""}`}
            onClick={() => setCategory(option)}
            aria-pressed={category === option}
          >
            {option}
          </button>
        ))}
      </div>

      {filteredTemplates.length > 0 ? (
        <div className="template-grid">
          {filteredTemplates.map((template) => (
            <article className="template-card" key={template.id}>
              <div className={`template-art scene-${template.scene}`} role="img" aria-label={`${template.name} vertical video preview`}>
                <span className="template-orb" aria-hidden="true" />
                <span className="template-silhouette" aria-hidden="true"><i /><b /></span>
                <span className="template-category-badge">{template.category}</span>
                <span className={`template-caption-sample caption-${template.style}`}>
                  <span>{template.caption[0]}</span><strong>{template.caption[1]}</strong>
                </span>
                <span className="template-art-footer"><Captions size={12} /> SPEAKYTRANS PRESET</span>
              </div>
              <div className="template-card-content">
                <div className="template-card-title">
                  <div><h2>{template.name}</h2><p>{template.description}</p></div>
                  <span className={`template-style-dot style-dot-${template.style}`} aria-label={`${template.style} caption style`} />
                </div>
                <div className="template-card-meta"><span>{template.style === "highlight" ? "Pop captions" : `${template.style[0].toUpperCase()}${template.style.slice(1)} captions`}</span><span>{template.filterLabel} filter</span></div>
                <button type="button" className="template-use-button" onClick={() => onUseTemplate(template)} aria-label={`Use ${template.name} template`}>
                  <span>Use template</span><ArrowRight size={14} />
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : (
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
