import React from 'react';
import { STAGES, TOOLS } from '../anatomy/model';
import { BRANDING } from '../lib/theme';
import { useStudio } from '../lib/studio';
import { Vibe } from './views/vibe';
import { Generate } from './views/generate';
import { Stems } from './views/stems';
import { Editor } from './views/editor';
import { Market } from './views/market';

export const Screen: React.FC = () => {
  const { stage, tool } = useStudio();
  const activeStage = STAGES.find((s) => s.id === stage) ?? STAGES[2];
  const activeTool = TOOLS.find((t) => t.id === tool) ?? TOOLS[0];

  const title = stage === 'edit' ? activeTool.title : activeStage.title;
  const copy = stage === 'edit' ? activeTool.copy : activeStage.copy;
  const docsPath = stage === 'edit' ? activeTool.docs : activeStage.docs;

  return (
    <div className="studio-app-wrap">
      <div className="director-screen" data-stage={stage}>
        {stage === 'vibe' && <Vibe />}
        {stage === 'generate' && <Generate />}
        {stage === 'stems' && <Stems />}
        {stage === 'edit' && <Editor />}
        {stage === 'earn' && <Market />}
      </div>

      <div className="stage-caption">
        <div className="stage-caption-head">
          <span className="stage-code" style={{ color: activeStage.color, borderColor: activeStage.color }}>
            {activeStage.code}
          </span>
          <h3>{title}</h3>
          <a
            className="stage-docs-link"
            href={`${BRANDING.docsUrl}${docsPath}`}
            target="_blank"
            rel="noreferrer"
          >
            Docs ↗
          </a>
        </div>
        <p className="stage-copy">{copy}</p>
      </div>
    </div>
  );
};
