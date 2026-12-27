import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { reactive, toRefs } from 'vue';
import { useDialogState } from '../../../../hooks/dialog/useDialogState';

describe('cascade menu dialog state', () => {
  it('keeps template refs synchronized with the existing open and close handlers', () => {
    // The application auto-imports Vue reactive; the standalone Vitest runner does not.
    vi.stubGlobal('reactive', reactive);
    try {
      const { dialog, openDialog, closeDialog } = useDialogState('级联删除菜单');
      const { visible, title } = toRefs(dialog);
      expect(visible.value).toBe(false);
      expect(title.value).toBe('级联删除菜单');
      openDialog();
      expect(visible.value).toBe(true);
      visible.value = false;
      expect(dialog.visible).toBe(false);
      openDialog();
      closeDialog();
      expect(visible.value).toBe(false);
      expect(title.value).toBe('级联删除菜单');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('binds the actual page to refs without changing cascade actions', () => {
    const source = readFileSync(new URL('../index.vue', import.meta.url), 'utf8');
    expect(source).toContain('v-model="deleteVisible" :title="deleteTitle"');
    expect(source).toContain('const { visible: deleteVisible, title: deleteTitle } = toRefs(deleteDialog);');
    expect(source).toContain('@click="submitDeleteForm"');
    expect(source).toContain('@click="cancelCascade"');
    expect(source).toContain('await cascadeDelMenu(menuIds)');
  });
});
