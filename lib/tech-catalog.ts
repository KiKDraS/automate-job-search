/**
 * Neutral technology dictionary for the stack check.
 *
 * This is a recognition list, not an opinion about the user's stack. The
 * user's stack lives in `profile.md` and is confirmed during setup; the
 * catalog only helps find technology names in postings and profiles.
 */

export interface TechTerm {
  name: string
  aliases: string[]
}

export const TECH_CATALOG: readonly TechTerm[] = [
  { name: "JavaScript", aliases: ["javascript", "java script"] },
  { name: "TypeScript", aliases: ["typescript", "type script"] },
  { name: "Python", aliases: ["python"] },
  { name: "Java", aliases: ["java"] },
  { name: "C#", aliases: ["c#", "c sharp"] },
  { name: ".NET", aliases: [".net", "dotnet", "asp.net"] },
  { name: "PHP", aliases: ["php"] },
  { name: "Ruby", aliases: ["ruby"] },
  { name: "Go", aliases: ["golang", "go lang", "go"] },
  { name: "Rust", aliases: ["rust"] },
  { name: "Kotlin", aliases: ["kotlin"] },
  { name: "Swift", aliases: ["swift"] },
  { name: "C++", aliases: ["c++", "cpp"] },
  { name: "SQL", aliases: ["sql"] },
  { name: "HTML", aliases: ["html", "html5"] },
  { name: "CSS", aliases: ["css", "css3"] },
  { name: "Sass", aliases: ["sass", "scss"] },
  { name: "React", aliases: ["react", "react.js", "reactjs"] },
  { name: "Angular", aliases: ["angular", "angular.js", "angularjs"] },
  { name: "Vue", aliases: ["vue", "vue.js", "vuejs"] },
  { name: "Svelte", aliases: ["svelte", "sveltekit"] },
  { name: "Next.js", aliases: ["next.js", "nextjs", "next js"] },
  { name: "Nuxt", aliases: ["nuxt", "nuxt.js", "nuxtjs"] },
  { name: "Remix", aliases: ["remix"] },
  { name: "Astro", aliases: ["astro"] },
  { name: "Redux", aliases: ["redux"] },
  { name: "Tailwind CSS", aliases: ["tailwind", "tailwindcss", "tailwind css"] },
  { name: "Bootstrap", aliases: ["bootstrap"] },
  { name: "Material UI", aliases: ["material ui", "mui"] },
  { name: "Storybook", aliases: ["storybook"] },
  { name: "Three.js", aliases: ["three.js", "threejs"] },
  { name: "PixiJS", aliases: ["pixi", "pixijs", "pixi.js"] },
  { name: "WebGL", aliases: ["webgl", "webgpu"] },
  { name: "React Native", aliases: ["react native"] },
  { name: "Flutter", aliases: ["flutter"] },
  { name: "Unity", aliases: ["unity"] },
  { name: "Unreal Engine", aliases: ["unreal", "unreal engine"] },
  { name: "Node.js", aliases: ["node.js", "nodejs", "node"] },
  { name: "Express", aliases: ["express.js", "expressjs", "express"] },
  { name: "NestJS", aliases: ["nestjs", "nest.js"] },
  { name: "Django", aliases: ["django"] },
  { name: "Flask", aliases: ["flask"] },
  { name: "FastAPI", aliases: ["fastapi"] },
  { name: "Spring", aliases: ["spring boot", "spring framework"] },
  { name: "Ruby on Rails", aliases: ["ruby on rails", "rails"] },
  { name: "Laravel", aliases: ["laravel"] },
  { name: "GraphQL", aliases: ["graphql"] },
  { name: "REST", aliases: ["restful", "rest api", "rest apis"] },
  { name: "gRPC", aliases: ["grpc"] },
  { name: "PostgreSQL", aliases: ["postgresql", "postgres"] },
  { name: "MySQL", aliases: ["mysql"] },
  { name: "SQLite", aliases: ["sqlite"] },
  { name: "MongoDB", aliases: ["mongodb", "mongo"] },
  { name: "Redis", aliases: ["redis"] },
  { name: "Elasticsearch", aliases: ["elasticsearch", "elastic search"] },
  { name: "Kafka", aliases: ["kafka"] },
  { name: "Spark", aliases: ["spark", "apache spark"] },
  { name: "Hadoop", aliases: ["hadoop"] },
  { name: "Snowflake", aliases: ["snowflake"] },
  { name: "BigQuery", aliases: ["bigquery", "big query"] },
  { name: "dbt", aliases: ["dbt"] },
  { name: "Airflow", aliases: ["airflow"] },
  { name: "Pandas", aliases: ["pandas"] },
  { name: "NumPy", aliases: ["numpy"] },
  { name: "AWS", aliases: ["aws", "amazon web services"] },
  { name: "Azure", aliases: ["azure"] },
  { name: "GCP", aliases: ["gcp", "google cloud"] },
  { name: "Docker", aliases: ["docker"] },
  { name: "Kubernetes", aliases: ["kubernetes", "k8s"] },
  { name: "Terraform", aliases: ["terraform"] },
  { name: "Ansible", aliases: ["ansible"] },
  { name: "Jenkins", aliases: ["jenkins"] },
  { name: "GitHub Actions", aliases: ["github actions"] },
  { name: "GitLab CI", aliases: ["gitlab ci", "gitlab-ci"] },
  { name: "CI/CD", aliases: ["ci/cd", "cicd", "continuous integration"] },
  { name: "Jest", aliases: ["jest"] },
  { name: "Vitest", aliases: ["vitest"] },
  { name: "Cypress", aliases: ["cypress"] },
  { name: "Playwright", aliases: ["playwright"] },
  { name: "Jasmine", aliases: ["jasmine"] },
  { name: "Karma", aliases: ["karma"] },
  { name: "Mocha", aliases: ["mocha"] },
  { name: "Vite", aliases: ["vite"] },
  { name: "Webpack", aliases: ["webpack"] },
  { name: "Babel", aliases: ["babel"] },
  { name: "Figma", aliases: ["figma"] },
  { name: "Sketch", aliases: ["sketch"] },
  { name: "Adobe XD", aliases: ["adobe xd"] },
  { name: "Photoshop", aliases: ["photoshop"] },
  { name: "Illustrator", aliases: ["illustrator"] },
  { name: "Accessibility", aliases: ["accessibility", "a11y", "wcag"] },
  { name: "Design Systems", aliases: ["design system", "design systems"] },
  { name: "PWA", aliases: ["pwa", "progressive web app", "progressive web apps"] },
  { name: "Web Components", aliases: ["web components", "custom elements", "shadow dom"] },
  { name: "WordPress", aliases: ["wordpress"] },
  { name: "Elementor", aliases: ["elementor"] },
  { name: "GA4", aliases: ["ga4", "google analytics 4", "google analytics"] },
  { name: "GTM", aliases: ["gtm", "google tag manager"] },
  { name: "Lighthouse", aliases: ["lighthouse"] },
  { name: "Adobe Experience Manager", aliases: ["aem", "adobe experience manager"] },
  { name: "Shopify", aliases: ["shopify"] },
  { name: "Drupal", aliases: ["drupal"] },
  { name: "PrestaShop", aliases: ["prestashop"] },
  { name: "Agile", aliases: ["agile", "scrum", "kanban"] },
  { name: "Jira", aliases: ["jira"] },
  { name: "Confluence", aliases: ["confluence"] },
  { name: "Git", aliases: ["git"] },
  { name: "GitHub", aliases: ["github"] },
  { name: "Bitbucket", aliases: ["bitbucket"] },
  { name: "Maven", aliases: ["maven"] },
  { name: "Salesforce", aliases: ["salesforce"] },
  { name: "SAP", aliases: ["sap"] },
]

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ")
}

/**
 * Validate names and aliases. Returns a list of errors; empty means valid.
 * Aliases are case-insensitive, so collisions are checked on the normalized
 * form.
 */
export function validateCatalog(terms: readonly TechTerm[]): string[] {
  const errors: string[] = []
  const names = new Map<string, string>()
  const aliases = new Map<string, string>()

  for (const term of terms) {
    const name = term.name.trim()
    if (name === "") {
      errors.push("empty term name")
      continue
    }
    const nameKey = normalize(name)
    if (names.has(nameKey)) errors.push(`duplicate name: ${name}`)
    names.set(nameKey, name)
    if (term.aliases.length === 0) errors.push(`no aliases: ${name}`)

    const ownAliases = new Set<string>()
    for (const raw of term.aliases) {
      const alias = normalize(raw)
      if (alias === "") {
        errors.push(`empty alias for ${name}`)
        continue
      }
      if (ownAliases.has(alias)) errors.push(`duplicate alias in ${name}: ${raw}`)
      ownAliases.add(alias)
      const owner = aliases.get(alias)
      if (owner !== undefined && normalize(owner) !== nameKey) {
        errors.push(`alias "${raw}" is used by ${owner} and ${name}`)
      }
      aliases.set(alias, name)
    }
  }

  for (const [nameKey, name] of names) {
    const owner = aliases.get(nameKey)
    if (owner !== undefined && normalize(owner) !== nameKey) {
      errors.push(`name "${name}" collides with an alias of ${owner}`)
    }
  }

  return errors
}

/**
 * Merge the shipped catalog with the user's local overlay. Overlay terms with
 * an existing name extend that term's aliases; new names are appended.
 */
export function mergeCatalog(
  base: readonly TechTerm[],
  overlay: readonly TechTerm[],
): TechTerm[] {
  const merged = base.map((term) => ({ name: term.name, aliases: [...term.aliases] }))
  const byName = new Map(merged.map((term) => [normalize(term.name), term]))

  for (const term of overlay) {
    const name = term.name.trim()
    const key = normalize(name)
    const existing = byName.get(key)
    if (existing !== undefined) {
      for (const raw of term.aliases) {
        const alias = raw.trim()
        if (alias === "") continue
        if (!existing.aliases.some((current) => normalize(current) === normalize(alias))) {
          existing.aliases.push(alias)
        }
      }
      continue
    }
    const copy = { name, aliases: term.aliases.map((alias) => alias.trim()).filter(Boolean) }
    merged.push(copy)
    byName.set(key, copy)
  }

  return merged
}

/** Parse the local overlay JSON (or a catalog-shaped JSON file). */
export function parseCatalog(source: string): TechTerm[] {
  const parsed: unknown = JSON.parse(source)
  if (typeof parsed !== "object" || parsed === null || !Array.isArray((parsed as { terms?: unknown }).terms)) {
    throw new Error("catalog must be an object with a terms array")
  }

  return (parsed as { terms: unknown[] }).terms.map((item, index) => {
    if (typeof item !== "object" || item === null) {
      throw new Error(`terms[${index}] must be an object`)
    }
    const name = (item as { name?: unknown }).name
    const aliases = (item as { aliases?: unknown }).aliases
    if (typeof name !== "string" || name.trim() === "") {
      throw new Error(`terms[${index}].name must be a non-empty string`)
    }
    if (!Array.isArray(aliases) || aliases.some((alias) => typeof alias !== "string")) {
      throw new Error(`terms[${index}].aliases must be an array of strings`)
    }
    return {
      name: name.trim(),
      aliases: aliases.map((alias) => alias.trim()).filter((alias) => alias !== ""),
    }
  })
}
