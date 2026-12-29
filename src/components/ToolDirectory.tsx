import { useState } from "react";
import { ChevronRight, Search } from "lucide-react";
import { searchTools, TOOL_CATEGORIES, type ToolTarget } from "../lib/toolCatalog";

/** Every function in the studio, grouped by category. Choosing one goes to where it lives. */
export function ToolDirectory({ onOpen }: { onOpen: (target: ToolTarget) => void }) {
  const [query, setQuery] = useState("");
  const tools = searchTools(query);

  return (
    <section className="tool-directory">
      <label className="tool-search">
        <Search size={13} aria-hidden="true" />
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search tools, effects, transitions…" aria-label="Search all tools" />
      </label>
      {tools.length === 0 && <p className="tool-no-results" role="status">Nothing matches “{query.trim()}”. Try another word.</p>}
      {TOOL_CATEGORIES.map((category) => {
        const items = tools.filter((tool) => tool.category === category);
        const sections = [...new Set(items.map((tool) => tool.section))];
        return items.length > 0 && (
          <section className="tool-category" key={category} aria-label={category}>
            <h3>{category}</h3>
            {sections.map((section) => (
              <div key={section}>
                <h4>{section}</h4>
                <ul>
                  {items.filter((tool) => tool.section === section).map((tool) => (
                    <li key={tool.name}><button type="button" onClick={() => onOpen(tool.target)}><span>{tool.name}</span><ChevronRight size={11} aria-hidden="true" /></button></li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        );
      })}
    </section>
  );
}
