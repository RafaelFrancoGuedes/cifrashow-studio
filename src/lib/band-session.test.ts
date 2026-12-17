import { describe, expect, it } from 'vitest';
import { applyBandPacket, bandSnapshotSchema, invitationSchema, type BandSnapshot } from './band-session';
const snapshot = (): BandSnapshot => ({ id: 'room', code: 'ABC123', leaderName: 'Ana', revision: 4, ended: false, state: { songId: 's1', song: { id: 's1', title: 'Canção', artist: 'Banda', content: '[C]Uma canção', key: 'C', capo: 0, transpose: 0, scrollSpeed: 1 }, repertoire: 'Bloco 1', songs: [{ id: 's1', title: 'Canção' }], index: 0, flats: false, playing: false, voice: false, anchor: { line: 4, offset: 0.5, progress: 0.4 } } });
describe('sessão de banda', () => {
  it('convidado que entra no meio recebe cifra e posição completas', () => { const value = bandSnapshotSchema.parse(snapshot()); expect(value.state.song.content).toBe('[C]Uma canção'); expect(value.state.anchor.line).toBe(4); });
  it('tom e rolagem acompanham sem reenviar a cifra', () => { const s = snapshot(); const { song, ...state } = s.state; const next = applyBandPacket(s, { revision: 5, ended: false, state: { ...state, playing: true, song: { ...song, transpose: 2 }, anchor: { line: 8, offset: 0.5, progress: 0.6 } } }); expect(next.state.song.transpose).toBe(2); expect(next.state.playing).toBe(true); expect(next.state.anchor.line).toBe(8); });
  it('pacote atrasado não volta para a música ou posição anterior', () => { const s = snapshot(); expect(applyBandPacket(s, { revision: 3, ended: false, state: { ...s.state, anchor: { line: 1, offset: 0, progress: 0 } } })).toBe(s); });
  it('trocar repertório troca a cifra do convidado', () => { const s = snapshot(); const next = applyBandPacket(s, { revision: 5, ended: false, state: { ...s.state, repertoire: 'Bloco 2', songId: 's2', song: { ...s.state.song, id: 's2', title: 'Outra' }, index: 0, songs: [{ id: 's2', title: 'Outra' }] } }); expect(next.state.repertoire).toBe('Bloco 2'); expect(next.state.song.title).toBe('Outra'); });
  it('pacote incompleto de outra música não exibe a cifra errada', () => { const s = snapshot(); const { song: _, ...state } = s.state; expect(applyBandPacket(s, { revision: 5, ended: false, state: { ...state, songId: 's2' } })).toBe(s); });
  it('encerrar chega ao convidado', () => { const s = snapshot(); expect(applyBandPacket(s, { revision: 5, ended: true, state: s.state }).ended).toBe(true); });
  it('só código curto não basta para ler uma sessão privada', () => { expect(invitationSchema.safeParse({ code: 'ABC123', token: '' }).success).toBe(false); expect(invitationSchema.safeParse({ code: 'ABC123', token: 'a'.repeat(32) }).success).toBe(true); });
});
it('atualização de posição conserva a cifra já recebida', () => {
  const s = snapshot(); const { song: _, ...state } = s.state;
  const next = applyBandPacket(s, { revision: 5, ended: false, state: { ...state, anchor: { line: 12, offset: 0.5, progress: 0.8 } } });
  expect(next.state.song.content).toBe('[C]Uma canção'); expect(next.state.anchor.line).toBe(12);
});
