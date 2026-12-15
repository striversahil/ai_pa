import type { TemplateButton, TemplateCategory, TemplateRecord, HeaderType } from "./types";

export interface TemplateInput {
  name: string;
  language: string;
  category: TemplateCategory;
  header_type: HeaderType;
  header_text?: string;
  header_media_url?: string;
  body_text: string;
  footer_text?: string;
  buttons: TemplateButton[];
  samples: Record<string, string>;
}

export function extractVariables(text: string): string[] {
  const pattern = new RegExp("{{\\s*([a-zA-Z0-9_]+)\\s*}}", "g");
  const found: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    if (!found.includes(match[1])) found.push(match[1]);
  }
  return found;
}

export function isPositional(variables: string[]): boolean {
  return variables.length > 0 && variables.every((value) => /^\d+$/.test(value));
}

export function validateTemplateInput(input: TemplateInput): string[] {
  const errors: string[] = [];
  if (!input.name || !/^[a-z0-9_]{3,512}$/.test(input.name)) {
    errors.push("Template name must be 3-512 characters using lowercase letters, numbers and underscores.");
  }
  if (!/^[a-z]{2,3}(_[A-Z]{2})?$/.test(input.language || "")) {
    errors.push("Language must look like en, en_US or pt_BR.");
  }
  if (!["MARKETING", "UTILITY"].includes(input.category)) {
    errors.push("Choose the Marketing or Utility category.");
  }
  if (!input.body_text || input.body_text.trim().length === 0) {
    errors.push("Message body is required.");
  }
  if (input.body_text.length > 1024) {
    errors.push("Message body cannot exceed 1,024 characters.");
  }
  const variables = extractVariables(input.body_text);
  if (variables.length > 20) {
    errors.push("A template can use at most 20 body variables.");
  }
  if (variables.length > 0) {
    const positional = isPositional(variables);
    const mixed = variables.some((value) => /^\d+$/.test(value)) && !positional;
    if (mixed) {
      errors.push("Use either all numbered variables or all named variables, not both.");
    }
    if (positional) {
      const numbers = variables.map(Number);
      numbers.forEach((value, index) => {
        if (value !== index + 1) {
          errors.push("Numbered variables must run in order: {{1}}, {{2}}, {{3}}...");
        }
      });
    } else {
      variables.forEach((value) => {
        if (!/^[a-z][a-z0-9_]*$/.test(value)) {
          errors.push("Named variable " + value + " must start with a lowercase letter and use lowercase letters, numbers or underscores.");
        }
      });
    }
    variables.forEach((value) => {
      if (!input.samples[value] || !input.samples[value].trim()) {
        errors.push("Add a sample value for {{" + value + "}}.");
      }
    });
    const staticText = input.body_text.replace(new RegExp("{{\\s*[a-zA-Z0-9_]+\\s*}}", "g"), "").trim();
    if (staticText.length < 10) {
      errors.push("Add more fixed wording around the variables; Meta can reject templates that are mostly variables.");
    }
  }
  if (input.header_type === "TEXT") {
    if (!input.header_text || !input.header_text.trim()) {
      errors.push("Text header content is required.");
    } else if (input.header_text.length > 60) {
      errors.push("Text header cannot exceed 60 characters.");
    } else if (extractVariables(input.header_text).length > 0) {
      errors.push("Dynamic text headers are not supported in this build. Use a static header.");
    }
  }
  if (["IMAGE", "VIDEO", "DOCUMENT"].includes(input.header_type)) {
    const publicAsset =
      /^https:\/\//.test(input.header_media_url || "") ||
      /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(input.header_media_url || "");
    if (!publicAsset) {
      errors.push("Attach a media sample or use a public HTTPS asset URL.");
    }
  }
  if (input.footer_text && input.footer_text.length > 60) {
    errors.push("Footer cannot exceed 60 characters.");
  }
  if (input.buttons.length > 10) {
    errors.push("A template can have at most 10 buttons.");
  }
  const counts = {
    QUICK_REPLY: input.buttons.filter((button) => button.type === "QUICK_REPLY").length,
    URL: input.buttons.filter((button) => button.type === "URL").length,
    PHONE_NUMBER: input.buttons.filter((button) => button.type === "PHONE_NUMBER").length,
    COPY_CODE: input.buttons.filter((button) => button.type === "COPY_CODE").length,
  };
  if (counts.QUICK_REPLY > 10) errors.push("At most 10 quick-reply buttons are allowed.");
  if (counts.URL > 2) errors.push("At most 2 URL buttons are allowed.");
  if (counts.PHONE_NUMBER > 1) errors.push("At most 1 phone-number button is allowed.");
  if (counts.COPY_CODE > 1) errors.push("At most 1 copy-code button is allowed.");
  input.buttons.forEach((button, index) => {
    const label = "Button " + (index + 1);
    if (!button.text || !button.text.trim()) errors.push(label + " needs a label.");
    if (button.text && button.text.length > 25) errors.push(label + " label cannot exceed 25 characters.");
    if (button.type === "URL") {
      if (!button.url || !/^https:\/\/.+/i.test(button.url)) errors.push(label + " needs a valid HTTPS URL.");
      if (button.url && button.url.length > 2000) errors.push(label + " URL is too long.");
      if (button.url && extractVariables(button.url).length > 0) {
        errors.push(label + " dynamic URL variables are not supported in this build.");
      }
    }
    if (button.type === "PHONE_NUMBER") {
      if (!button.phone_number || !/^\+?[0-9]{6,20}$/.test(button.phone_number)) {
        errors.push(label + " needs a valid phone number (6-20 digits).");
      }
    }
    if (button.type === "COPY_CODE") {
      if (!button.example || button.example.length > 20) {
        errors.push(label + " needs a sample code of 20 characters or fewer.");
      }
    }
  });
  return errors;
}

export function templateFromRecord(record: TemplateRecord): TemplateInput {
  return {
    name: record.name,
    language: record.language,
    category: record.category,
    header_type: record.header_type,
    header_text: record.header_text || "",
    header_media_url: record.header_media_url || "",
    body_text: record.body_text,
    footer_text: record.footer_text || "",
    buttons: record.buttons || [],
    samples: record.samples || {},
  };
}

export function buildCreatePayload(input: TemplateInput, headerHandle?: string): Record<string, unknown> {
  const variables = extractVariables(input.body_text);
  const components: Array<Record<string, unknown>> = [];
  if (input.header_type === "TEXT") {
    components.push({ type: "HEADER", format: "TEXT", text: input.header_text || "" });
  } else if (["IMAGE", "VIDEO", "DOCUMENT"].includes(input.header_type)) {
    components.push({
      type: "HEADER",
      format: input.header_type,
      example: { header_handle: [headerHandle || ""] },
    });
  }
  const body: Record<string, unknown> = { type: "BODY", text: input.body_text };
  if (variables.length > 0) {
    body.example = { body_text: [variables.map((key) => input.samples[key] || "")] };
  }
  components.push(body);
  if (input.footer_text && input.footer_text.trim()) {
    components.push({ type: "FOOTER", text: input.footer_text.trim() });
  }
  if (input.buttons.length > 0) {
    components.push({
      type: "BUTTONS",
      buttons: input.buttons.map((button) => {
        if (button.type === "URL") {
          return { type: "URL", text: button.text, url: button.url || "" };
        }
        if (button.type === "PHONE_NUMBER") {
          return { type: "PHONE_NUMBER", text: button.text, phone_number: button.phone_number || "" };
        }
        if (button.type === "COPY_CODE") {
          return { type: "COPY_CODE", example: button.example || "" };
        }
        return { type: "QUICK_REPLY", text: button.text };
      }),
    });
  }
  return {
    name: input.name,
    language: input.language,
    category: input.category,
    parameter_format: isPositional(variables) ? "positional" : "named",
    components,
  };
}

export function buildSendComponents(
  template: TemplateRecord,
  params: Record<string, string>,
  mediaUrl: string | null
): unknown[] {
  const components: Array<Record<string, unknown>> = [];
  if (["IMAGE", "VIDEO", "DOCUMENT"].includes(template.header_type)) {
    const url = mediaUrl || template.header_media_url;
    if (url) {
      const key = template.header_type.toLowerCase();
      components.push({
        type: "header",
        parameters: [{ type: key, [key]: { link: url } }],
      });
    }
  }
  const variables = extractVariables(template.body_text);
  if (variables.length > 0) {
    const positional = isPositional(variables);
    components.push({
      type: "body",
      parameters: variables.map((key) => {
        const parameter: Record<string, unknown> = {
          type: "text",
          text: params[key] || "",
        };
        if (!positional) parameter.parameter_name = key;
        return parameter;
      }),
    });
  }
  return components;
}

export function previewBody(text: string, samples: Record<string, string>): string {
  return text.replace(new RegExp("{{\\s*([a-zA-Z0-9_]+)\\s*}}", "g"), (_, key: string) => {
    return samples[key] || "{{" + key + "}}";
  });
}
