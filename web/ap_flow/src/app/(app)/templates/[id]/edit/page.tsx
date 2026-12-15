import { notFound, redirect } from "next/navigation";
import { getTemplate } from "@/lib/templates";
import { TemplateBuilder } from "@/components/template-builder";

export default async function EditTemplatePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const template = await getTemplate(id);
  if (!template) notFound();
  if (template.status !== "DRAFT") redirect("/templates/" + id);
  return <TemplateBuilder mode="edit" initial={template} />;
}
