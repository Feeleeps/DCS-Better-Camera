import { describe, expect, it } from 'vitest';
import { summarizeReleaseNotes } from '../src/renderer/utils/releaseNotesMarkdown';

describe('releaseNotesMarkdown', () => {
  it('strips markdown syntax and downloads section into clean summary text', () => {
    const md = `## What's New in DCS Better Camera v1.0.3

### New Features & Fixes
- **Multiple Keybinds per Action & View:** Click the **\`+\`** button next to any control.
- **Smooth Sliders:** Cached scans for \`settings_update\`.

### Downloads
- **DCS-Better-Camera-Setup-1.0.3.exe** — Installer`;

    const summary = summarizeReleaseNotes(md);
    expect(summary).not.toContain('##');
    expect(summary).not.toContain('**');
    expect(summary).not.toContain('`');
    expect(summary).not.toContain('Downloads');
    expect(summary).toContain('Multiple Keybinds per Action & View: Click the + button next to any control.');
    expect(summary).toContain('Smooth Sliders: Cached scans for settings_update.');
  });
});
