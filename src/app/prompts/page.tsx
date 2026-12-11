'use client';

import { PromptView } from '@/components/reference-views';
import { useWorkspace } from '@/components/workspace-provider';
import { WorkspaceHeading } from '@/components/workspace-shell';

export default function PromptsPage() {
  const { model, update, notify } = useWorkspace();
  return <>
    <WorkspaceHeading title="프롬프트 검수" showLanguages />
    <PromptView model={model} update={update} notify={notify} />
  </>;
}
