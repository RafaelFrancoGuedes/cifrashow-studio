import { describe, expect, it } from 'vitest';
import { isPreviewHost, offlinePage } from './offline';

describe('abrir o app sem internet', () => {
  it('vale no app publicado e em domínio próprio', () => {
    expect(isPreviewHost('cifrashow.lovable.app')).toBe(false);
    expect(isPreviewHost('www.cifrashow.com.br')).toBe(false);
    expect(isPreviewHost('preview-v2--loja.exemplo.com')).toBe(false);
  });
  it('nunca vale nas prévias do editor', () => {
    expect(isPreviewHost('id-preview--885c7924-16c2-4e7c-847b-9f094f3b4dda.lovable.app')).toBe(true);
    expect(isPreviewHost('preview--cifrashow.lovable.app')).toBe(true);
    expect(isPreviewHost('project--885c7924-dev.lovable.app')).toBe(true);
    expect(isPreviewHost('abc.lovableproject.com')).toBe(true);
  });
  it('guarda as telas do app, mas não convites de banda nem retornos de login', () => {
    expect(offlinePage('/')).toBe(true);
    expect(offlinePage('/cifra/abc')).toBe(true);
    expect(offlinePage('/banda/ABC123')).toBe(false);
    expect(offlinePage('/~oauth/callback')).toBe(false);
  });
});
