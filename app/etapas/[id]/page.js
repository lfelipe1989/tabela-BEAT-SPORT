'use client';
import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { supabase } from '../../../lib/supabaseClient';
import { getAdminPassword } from '../../../lib/adminClient';
import PageHeader from '../../../components/PageHeader';
import {
  performDraw,
  estimateSchedule,
  computeStandings,
  computeSetsResult,
  advanceBracket,
  generateKnockoutFromGroups,
  bestNextPlaced,
  placementsFromBracket,
  thirdPlacePending,
  roundLabel,
  performDoubleElimDraw,
  advanceDoubleElim,
  placementsFromDoubleElim,
  thirdPlacePendingDoubleElim,
  listByeSlots,
  normalizeTorneio,
  findMatch,
  teamIdsInDraw,
  placeTeamOnBye,
  isByeId,
} from '../../../lib/bracketEngine';
import { buildMatchGraph } from '../../../lib/bracketEngine';
import { GraphContext, JogoTag, SlotName, FwdLine } from '../../../components/MatchMeta';
import { pontosPorColocacao } from '../../../lib/ranking';

const TIEBREAK = ['confronto_direto', 'vitorias', 'saldo_sets', 'saldo_pontos', 'sets_pro', 'pontos_pro'];
const FORMATOS = {
  grupos_eliminatoria: 'Grupos + eliminatórias',
  eliminatoria_simples: 'Eliminatória simples',
  grupos_apenas: 'Somente grupos',
  dupla_eliminatoria_ate_semi: 'Dupla eliminação até a semifinal',
};
const MODALIDADES = { volei: '🏐 Vôlei de praia', futevolei: '⚽ Futevôlei', beach_tenis: '🎾 Beach tênis' };

export default function EtapaPage() {
  const { id } = useParams();
  const router = useRouter();
  const [etapa, setEtapa] = useState(null);
  const [participantes, setParticipantes] = useState([]);
  const [atletas, setAtletas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [torneio, setTorneio] = useState(null);
  const [numGroups, setNumGroups] = useState(2);
  const [qualifiersPerGroup, setQualifiersPerGroup] = useState(2);
  const [extraEnabled, setExtraEnabled] = useState(false);
  const [extraQualifiers, setExtraQualifiers] = useState(1);
  const [editingMatchId, setEditingMatchId] = useState(null);
  const [editingSets, setEditingSets] = useState([[0, 0], [0, 0], [0, 0]]);
  const [finalResults, setFinalResults] = useState(null);
  const [busy, setBusy] = useState(false);
  const [pForm, setPForm] = useState({ atleta1_id: '', atleta2_id: '', cabeca_de_chave: false });
  const [editingEtapa, setEditingEtapa] = useState(false);
  const [etapaForm, setEtapaForm] = useState(null);
  const [shareToken, setShareToken] = useState(null);
  const [loadingToken, setLoadingToken] = useState(false);
  const [ligas, setLigas] = useState([]);
  const [editingParticipanteId, setEditingParticipanteId] = useState(null);
  const [participanteEditForm, setParticipanteEditForm] = useState(null);
  const [byeChoice, setByeChoice] = useState({});
  const [saveError, setSaveError] = useState('');
  const [estForm, setEstForm] = useState(null);
  const [estSaved, setEstSaved] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const { data: e } = await supabase.from('etapas').select('*').eq('id', id).single();
    setEtapa(e);
    setEtapaForm(e);
    setEstForm({ nivel: (e && e.nivel_jogo) || '', tempo: (e && e.tempo_medio_jogo) || '', quadras: (e && e.quadras) || '' });
    const { data: parts } = await supabase.from('etapa_participantes').select('*').eq('etapa_id', id);
    setParticipantes(parts || []);
    const { data: lg } = await supabase.from('ligas').select('*').order('nome');
    setLigas(lg || []);
    const { data: al } = await supabase.from('atletas').select('*').order('nome');
    setAtletas(al || []);

    if (e && e.estado_chaveamento) {
      setTorneio(normalizeTorneio(e.estado_chaveamento, e.disputa_terceiro));
    }
    if (e && e.status === 'finalizada') {
      const { data: res } = await supabase.from('etapa_resultados').select('*').eq('etapa_id', id).order('colocacao');
      setFinalResults(res || []);
    } else {
      setFinalResults(null);
    }
    setLoading(false);
  }, [id]);

  useEffect(() => {
    if (id) load();
  }, [id, load]);

  function atletaNome(aid) {
    const a = atletas.find((x) => x.id === aid);
    return a ? a.apelido || a.nome : '—';
  }
  function participanteNome(pid) {
    if (isByeId(pid)) return 'BYE';
    const p = participantes.find((x) => x.id === pid);
    if (!p) return '—';
    return p.atleta2_id ? `${atletaNome(p.atleta1_id)} / ${atletaNome(p.atleta2_id)}` : atletaNome(p.atleta1_id);
  }

  const teams = participantes.map((p) => ({ id: p.id, name: participanteNome(p.id), seed: p.cabeca_de_chave }));

  async function saveEstado(t, status) {
    const password = getAdminPassword();
    try {
      const res = await fetch(`/api/etapas/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-admin-password': password },
        body: JSON.stringify({ estado_chaveamento: t, status: status || 'em_andamento' }),
      });
      if (!res.ok) alert('Não foi possível salvar. Confira a internet e tente de novo.');
      return res.ok;
    } catch (err) {
      alert('Sem conexão: a alteração NÃO foi salva. Tente de novo.');
      return false;
    }
  }

  async function handleAddParticipante(e) {
    e.preventDefault();
    if (!pForm.atleta1_id) return;
    setBusy(true);
    const password = getAdminPassword();
    const res = await fetch(`/api/etapas/${id}/participantes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-password': password },
      body: JSON.stringify(pForm),
    });
    setBusy(false);
    if (res.ok) {
      setPForm({ atleta1_id: '', atleta2_id: '', cabeca_de_chave: false });
      load();
    } else {
      alert((await res.json()).error || 'Erro ao adicionar dupla');
    }
  }

  async function handleRemoveParticipante(pid) {
    if (!confirm('Remover esta dupla da etapa?')) return;
    const password = getAdminPassword();
    const res = await fetch(`/api/etapas/${id}/participantes`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', 'x-admin-password': password },
      body: JSON.stringify({ participante_id: pid }),
    });
    if (res.ok) load();
  }

  function openEditParticipante(p) {
    setEditingParticipanteId(p.id);
    setParticipanteEditForm({ atleta1_id: p.atleta1_id, atleta2_id: p.atleta2_id || '', cabeca_de_chave: p.cabeca_de_chave });
  }

  async function handleSaveParticipante(e) {
    e.preventDefault();
    const password = getAdminPassword();
    const res = await fetch(`/api/etapas/${id}/participantes`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-admin-password': password },
      body: JSON.stringify({ participante_id: editingParticipanteId, ...participanteEditForm }),
    });
    if (res.ok) {
      setEditingParticipanteId(null);
      load();
    } else {
      alert((await res.json()).error || 'Erro ao salvar dupla');
    }
  }

  function handleColocarNoBye(slot) {
    const pid = byeChoice[slot.byeId];
    if (!pid) {
      alert('Escolha a dupla que vai ocupar o lugar do BYE.');
      return;
    }
    const msg = slot.hasResult
      ? 'Esse jogo já tem resultado lançado. Ao colocar a dupla, ele volta a ser disputado e os jogos seguintes que dependiam dele serão zerados. Continuar?'
      : 'Colocar esta dupla no lugar do BYE? O jogo volta a ser disputado; se a dupla que avançou já jogou a fase seguinte, esse resultado será zerado.';
    if (!confirm(msg)) return;
    const next = placeTeamOnBye(torneio, slot.byeId, pid, etapa.disputa_terceiro);
    setTorneio(next);
    saveEstado(next, 'em_andamento');
    setByeChoice({ ...byeChoice, [slot.byeId]: '' });
  }

  async function handleSaveEtapa(e) {
    e.preventDefault();
    const password = getAdminPassword();
    const res = await fetch(`/api/etapas/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-admin-password': password },
      body: JSON.stringify({
        nome: etapaForm.nome,
        modalidade: etapaForm.modalidade,
        formato: etapaForm.formato,
        data_evento: etapaForm.data_evento,
        disputa_terceiro: etapaForm.disputa_terceiro,
        modo_ranking: etapaForm.modo_ranking,
        liga_id: etapaForm.liga_id,
      }),
    });
    if (res.ok) {
      setEditingEtapa(false);
      load();
    } else {
      alert((await res.json()).error || 'Erro ao salvar etapa');
    }
  }

  async function handleDeleteEtapa() {
    if (!confirm(`Excluir a etapa "${etapa.nome}"? Isso apaga duplas e resultados dela. Essa ação não pode ser desfeita.`)) return;
    const password = getAdminPassword();
    const res = await fetch(`/api/etapas/${id}`, {
      method: 'DELETE',
      headers: { 'x-admin-password': password },
    });
    if (res.ok) router.push('/etapas');
    else alert((await res.json()).error || 'Erro ao excluir etapa');
  }

  async function handleShowToken() {
    setLoadingToken(true);
    const password = getAdminPassword();
    const res = await fetch(`/api/etapas/${id}/token`, {
      headers: { 'x-admin-password': password },
    });
    setLoadingToken(false);
    if (res.ok) {
      const data = await res.json();
      setShareToken(data.token);
    } else {
      alert('Erro ao buscar o link.');
    }
  }

  async function handleRegenerateToken() {
    if (!confirm('Gerar um novo link? O link antigo de lançar resultado deixa de funcionar.')) return;
    setLoadingToken(true);
    const password = getAdminPassword();
    const res = await fetch(`/api/etapas/${id}/token`, {
      method: 'POST',
      headers: { 'x-admin-password': password },
    });
    setLoadingToken(false);
    if (res.ok) {
      const data = await res.json();
      setShareToken(data.token);
    } else {
      alert('Erro ao gerar novo link.');
    }
  }

  function copyLink(url) {
    navigator.clipboard.writeText(url);
    alert('Link copiado!');
  }

  function handleDraw() {
    if (etapa.formato === 'dupla_eliminatoria_ate_semi' && teams.length < 8) {
      alert('Esse formato exige pelo menos 8 duplas.');
      return;
    }
    if (!confirm('Confirmar sorteio? As duplas ficarão travadas para esta etapa.')) return;

    if (etapa.formato === 'dupla_eliminatoria_ate_semi') {
      const result = performDoubleElimDraw(teams);
      const adv = advanceDoubleElim(result, etapa.disputa_terceiro);
      const t = { doubleElim: { ...result, ...adv } };
      setTorneio(t);
      saveEstado(t, 'em_andamento');
      return;
    }

    const result = performDraw(etapa.formato, teams, numGroups);
    const extra = extraEnabled && result.groups.length > 0 ? Math.min(extraQualifiers, result.groups.length) : 0;
    let t = { ...result, champion: null, qualifiersPerGroup, extraQualifiers: extra };
    if (t.bracket) {
      const adv = advanceBracket(t.bracket, etapa.disputa_terceiro);
      t.bracket = adv.bracket;
      t.champion = adv.champion;
    }
    setTorneio(t);
    saveEstado(t, 'em_andamento');
  }

  function openEdit(matchId) {
    setEditingMatchId(matchId);
    setEditingSets([[0, 0], [0, 0], [0, 0]]);
  }

  async function saveMatch(matchId) {
    const sets = editingSets.filter((s) => (s[0] || 0) !== 0 || (s[1] || 0) !== 0);
    if (sets.length === 0) {
      alert('Informe o placar de ao menos um set.');
      return;
    }
    const m = findMatch(torneio, matchId);
    setBusy(true);
    setSaveError('');
    try {
      const res = await fetch(`/api/etapas/${id}/jogo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-password': getAdminPassword() },
        body: JSON.stringify({ matchId, sets, teamA: m ? m.teamA : null, teamB: m ? m.teamB : null }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.torneio) setTorneio(data.torneio);
      if (!res.ok) {
        const msg = data.error || 'Não foi possível salvar o resultado. Tente de novo.';
        setSaveError(msg);
        alert(msg);
        if (res.status === 409 || res.status === 404) setEditingMatchId(null);
        setBusy(false);
        return;
      }
      setEditingMatchId(null);
    } catch (err) {
      const msg = 'Sem conexão: o resultado NÃO foi salvo. Confira a internet e toque em Salvar de novo.';
      setSaveError(msg);
      alert(msg);
    }
    setBusy(false);
  }

  function handleChangeClassificacao(patch) {
    const next = { ...torneio, ...patch };
    setTorneio(next);
    saveEstado(next, 'em_andamento');
  }

  async function handleGenKnockout() {
    // usa o estado MAIS RECENTE do banco (outro árbitro pode ter lançado jogos)
    const { data: fresh } = await supabase.from('etapas').select('estado_chaveamento').eq('id', id).single();
    const base = fresh && fresh.estado_chaveamento ? normalizeTorneio(fresh.estado_chaveamento, etapa.disputa_terceiro) : torneio;
    if (base.bracket) {
      setTorneio(base);
      return;
    }
    const qtd = base.qualifiersPerGroup || qualifiersPerGroup;
    let bracket = generateKnockoutFromGroups(base.groups, base.groupMatches, TIEBREAK, qtd, teams, base.extraQualifiers || 0);
    if (!bracket) {
      alert('Não há duplas suficientes classificadas.');
      return;
    }
    const adv = advanceBracket(bracket, etapa.disputa_terceiro);
    const next = { ...base, bracket: adv.bracket, champion: adv.champion };
    setTorneio(next);
    const ok = await saveEstado(next, 'em_andamento');
    if (ok === false) alert('Não foi possível salvar a fase eliminatória. Confira a internet e tente de novo.');
  }

  async function handleFinalizar() {
    if (torneio.doubleElim) {
      if (thirdPlacePendingDoubleElim(torneio.doubleElim)) {
        alert('A disputa de 3º lugar está habilitada e ainda não tem resultado. Lance o resultado dela antes de finalizar.');
        return;
      }
      const colocacoes = placementsFromDoubleElim(torneio.doubleElim);
      if (Object.keys(colocacoes).length === 0) {
        alert('Nenhum resultado disponível ainda.');
        return;
      }
      const { data: pontosTabela } = await supabase.from('pontos_colocacao').select('*');
      const resultados = Object.entries(colocacoes)
        .filter(([participante_id]) => !isByeId(participante_id))
        .map(([participante_id, colocacao]) => ({
          participante_id,
          colocacao,
          pontos: pontosPorColocacao(colocacao, pontosTabela || []),
        }));
      setBusy(true);
      const password = getAdminPassword();
      const res = await fetch(`/api/etapas/${id}/resultados`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-password': password },
        body: JSON.stringify({ resultados }),
      });
      setBusy(false);
      if (res.ok) load();
      else alert('Erro ao salvar resultados finais.');
      return;
    }
    if (torneio.bracket && thirdPlacePending(torneio.bracket)) {
      alert('A disputa de 3º lugar está habilitada e ainda não tem resultado. Lance o resultado dela antes de finalizar.');
      return;
    }
    let colocacoes = {};
    if (torneio.bracket) {
      colocacoes = placementsFromBracket(torneio.bracket);
    } else if (torneio.groups && torneio.groups.length) {
      torneio.groups.forEach((g) => {
        const standings = computeStandings(g, torneio.groupMatches, TIEBREAK);
        standings.forEach((t, i) => {
          colocacoes[t.id] = i + 1;
        });
      });
    }
    if (Object.keys(colocacoes).length === 0) {
      alert('Nenhum resultado disponível ainda.');
      return;
    }
    const { data: pontosTabela } = await supabase.from('pontos_colocacao').select('*');
    const resultados = Object.entries(colocacoes)
      .filter(([participante_id]) => !isByeId(participante_id))
      .map(([participante_id, colocacao]) => ({
        participante_id,
        colocacao,
        pontos: pontosPorColocacao(colocacao, pontosTabela || []),
      }));
    setBusy(true);
    const password = getAdminPassword();
    const res = await fetch(`/api/etapas/${id}/resultados`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-password': password },
      body: JSON.stringify({ resultados }),
    });
    setBusy(false);
    if (res.ok) load();
    else alert('Erro ao salvar resultados finais.');
  }

  async function handleReabrir() {
    if (!confirm('Reabrir esta etapa? O resultado final salvo será apagado.')) return;
    const password = getAdminPassword();
    const res = await fetch(`/api/etapas/${id}/resultados`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', 'x-admin-password': password },
    });
    if (res.ok) load();
  }

  if (loading) return <div className="page"><div className="empty-hint">Carregando...</div></div>;
  if (!etapa) return <div className="page"><div className="empty-hint">Etapa não encontrada.</div></div>;

  const extraIds = new Set(
    torneio && torneio.groups
      ? bestNextPlaced(torneio.groups, torneio.groupMatches, TIEBREAK, torneio.qualifiersPerGroup || qualifiersPerGroup, torneio.extraQualifiers || 0).map((t) => t.id)
      : []
  );
  const locked = etapa.status !== 'planejada';

  const graph = buildMatchGraph(torneio, etapa.disputa_terceiro);

  const NIVEIS = [
    { k: 'iniciante', nome: 'Iniciante', min: 30 },
    { k: 'intermediario', nome: 'Intermediário', min: 25 },
    { k: 'avancado', nome: 'Avançado / Livre', min: 25 },
    { k: 'profissional', nome: 'Profissional', min: 20 },
    { k: 'personalizado', nome: 'Personalizado', min: null },
  ];
  const fmtDur = (min) => {
    const h = Math.floor(min / 60);
    const m = Math.round(min % 60);
    if (h === 0) return `${m}min`;
    return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
  };
  const estTempo = parseInt(estForm && estForm.tempo) || 0;
  const estQuadras = parseInt(estForm && estForm.quadras) || 0;
  const estUsaSorteio = !!(torneio && torneio.groups && torneio.groups.length);
  const estimativa =
    estTempo > 0 && estQuadras > 0 && participantes.length >= 2
      ? estimateSchedule({
          formato: etapa.formato,
          n: participantes.length,
          numGroups: estUsaSorteio ? torneio.groups.length : numGroups,
          qualifiersPerGroup: (torneio && torneio.qualifiersPerGroup) || qualifiersPerGroup,
          extraQualifiers: torneio && torneio.groups ? torneio.extraQualifiers || 0 : extraEnabled ? extraQualifiers : 0,
          thirdPlace: !!etapa.disputa_terceiro,
          courts: estQuadras,
          minutes: estTempo,
        })
      : null;

  async function handleSaveEstimativa() {
    const password = getAdminPassword();
    if (!password) return;
    const res = await fetch(`/api/etapas/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-admin-password': password },
      body: JSON.stringify({
        nivel_jogo: estForm.nivel || null,
        tempo_medio_jogo: estForm.tempo === '' ? null : estForm.tempo,
        quadras: estForm.quadras === '' ? null : estForm.quadras,
      }),
    });
    if (res.ok) {
      setEstSaved('Salvo ✓');
      setTimeout(() => setEstSaved(''), 2500);
    } else {
      setEstSaved('Erro ao salvar');
    }
  }

  return (
    <GraphContext.Provider value={graph}>
    <div className="page">
      <PageHeader title={etapa.nome} icon="🏐" />

      <div className="card">
        {!editingEtapa ? (
          <>
            <div className="grid2">
              <div>
                <span className="field-label">Modalidade</span>
                <div>{MODALIDADES[etapa.modalidade]}</div>
              </div>
              <div>
                <span className="field-label">Formato</span>
                <div>{FORMATOS[etapa.formato]}</div>
              </div>
            </div>
            <div className="grid2" style={{ marginTop: 10 }}>
              <div>
                <span className="field-label">Data</span>
                <div>{etapa.data_evento || '—'}</div>
              </div>
              <div>
                <span className="field-label">Disputa de 3º/4º lugar</span>
                <div>{etapa.disputa_terceiro ? 'Habilitada (jogo real)' : 'Desabilitada (empatados em 3º)'}</div>
              </div>
            </div>
            <div style={{ marginTop: 10 }}>
              <span className="field-label">Contabilização no ranking</span>
              <div>
                {etapa.modo_ranking === 'geral' && 'Ranking geral'}
                {etapa.modo_ranking === 'liga' && `Liga: ${(ligas.find((l) => l.id === etapa.liga_id) || {}).nome || '—'}`}
                {etapa.modo_ranking === 'nenhum' && 'Não contabiliza'}
              </div>
            </div>
            <div className="footer-actions">
              <button className="btn btn-ghost btn-sm" onClick={() => { setEtapaForm(etapa); setEditingEtapa(true); }}>
                ✏️ Editar etapa
              </button>
              <button className="btn btn-danger btn-sm" onClick={handleDeleteEtapa}>
                🗑️ Excluir etapa
              </button>
            </div>
          </>
        ) : (
          <form onSubmit={handleSaveEtapa}>
            <div className="grid2">
              <div className="field">
                <label className="field-label">Nome da etapa</label>
                <input type="text" value={etapaForm.nome} onChange={(e) => setEtapaForm({ ...etapaForm, nome: e.target.value })} required />
              </div>
              <div className="field">
                <label className="field-label">Data</label>
                <input type="date" value={etapaForm.data_evento || ''} onChange={(e) => setEtapaForm({ ...etapaForm, data_evento: e.target.value })} />
              </div>
              <div className="field">
                <label className="field-label">Modalidade{locked ? ' (travado após sorteio)' : ''}</label>
                <select value={etapaForm.modalidade} onChange={(e) => setEtapaForm({ ...etapaForm, modalidade: e.target.value })} disabled={locked}>
                  {Object.entries(MODALIDADES).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="field-label">Formato{locked ? ' (travado após sorteio)' : ''}</label>
                <select value={etapaForm.formato} onChange={(e) => setEtapaForm({ ...etapaForm, formato: e.target.value })} disabled={locked}>
                  {Object.entries(FORMATOS).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </div>
            </div>
            {etapa.formato !== 'grupos_apenas' && (
              <label className="chk-wrap" style={{ marginTop: 6, marginBottom: 10 }}>
                <input
                  type="checkbox"
                  checked={!!etapaForm.disputa_terceiro}
                  disabled={locked}
                  onChange={(e) => setEtapaForm({ ...etapaForm, disputa_terceiro: e.target.checked })}
                />{' '}
                Disputar 3º/4º lugar em jogo real{locked ? ' (travado após sorteio)' : ' (senão, os dois semifinalistas ficam empatados em 3º)'}
              </label>
            )}
            <div className="grid2">
              <div className="field">
                <label className="field-label">Contabilização no ranking</label>
                <select value={etapaForm.modo_ranking || 'geral'} onChange={(e) => setEtapaForm({ ...etapaForm, modo_ranking: e.target.value })}>
                  <option value="geral">Contar pro ranking geral</option>
                  <option value="liga">Contar só pra uma liga específica</option>
                  <option value="nenhum">Não contar pra nenhum ranking</option>
                </select>
              </div>
              {etapaForm.modo_ranking === 'liga' && (
                <div className="field">
                  <label className="field-label">Qual liga?</label>
                  <select value={etapaForm.liga_id || ''} onChange={(e) => setEtapaForm({ ...etapaForm, liga_id: e.target.value })}>
                    <option value="">Selecione...</option>
                    {ligas.map((l) => (
                      <option key={l.id} value={l.id}>{l.nome}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            <div className="footer-actions">
              <button className="btn btn-primary" type="submit">Salvar</button>
              <button className="btn btn-ghost" type="button" onClick={() => setEditingEtapa(false)}>Cancelar</button>
            </div>
          </form>
        )}
      </div>

      <div className="card">
        <h2 className="section-title">🔗 Compartilhar</h2>
        <div className="grid2">
          <div>
            <label className="field-label">Link de visualização (tabela e próximos jogos, sem senha)</label>
            <div className="footer-actions" style={{ marginTop: 6 }}>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => copyLink(`${window.location.origin}/etapas/${id}/ver`)}
              >
                📋 Copiar link de visualização
              </button>
            </div>
          </div>
          <div>
            <label className="field-label">Link para lançar resultado (sem senha de admin)</label>
            <div className="footer-actions" style={{ marginTop: 6 }}>
              {!shareToken ? (
                <button className="btn btn-ghost btn-sm" onClick={handleShowToken} disabled={loadingToken}>
                  🔒 Ver link de lançamento
                </button>
              ) : (
                <>
                  <button
                    className="btn btn-ocean btn-sm"
                    onClick={() => copyLink(`${window.location.origin}/etapas/${id}/lancar?t=${shareToken}`)}
                  >
                    📋 Copiar link de lançamento
                  </button>
                  <button className="btn btn-ghost btn-sm" onClick={handleRegenerateToken} disabled={loadingToken}>
                    🔄 Gerar novo link
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {etapa.status === 'finalizada' && finalResults && (
        <div className="card">
          <h2 className="section-title">🏆 Resultado final</h2>
          <table className="standings">
            <thead>
              <tr>
                <th>Colocação</th>
                <th>Dupla</th>
                <th>Pontos</th>
              </tr>
            </thead>
            <tbody>
              {finalResults.map((r) => (
                <tr key={r.id}>
                  <td>{r.colocacao}º</td>
                  <td>{participanteNome(r.participante_id)}</td>
                  <td>{r.pontos}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="footer-actions">
            <button className="btn btn-ghost btn-sm" onClick={handleReabrir}>
              🔄 Reabrir etapa
            </button>
          </div>
        </div>
      )}

{saveError && (
        <div className="warning-box" style={{ borderColor: '#c0392b' }}>
          ⚠️ {saveError}
        </div>
      )}

      <div className="card">
        <h2 className="section-title">Duplas / participantes ({participantes.length})</h2>
        <div className="teams-list">
          {participantes.map((p) =>
            editingParticipanteId === p.id ? (
              <form key={p.id} onSubmit={handleSaveParticipante} className="add-team-form" style={{ background: 'var(--n-cream)', padding: 10, borderRadius: 10 }}>
                <select
                  value={participanteEditForm.atleta1_id}
                  onChange={(e) => setParticipanteEditForm({ ...participanteEditForm, atleta1_id: e.target.value })}
                  required
                >
                  <option value="">Atleta 1</option>
                  {atletas.map((a) => (
                    <option key={a.id} value={a.id}>{a.nome}</option>
                  ))}
                </select>
                <select
                  value={participanteEditForm.atleta2_id}
                  onChange={(e) => setParticipanteEditForm({ ...participanteEditForm, atleta2_id: e.target.value })}
                >
                  <option value="">Atleta 2 (opcional)</option>
                  {atletas.map((a) => (
                    <option key={a.id} value={a.id}>{a.nome}</option>
                  ))}
                </select>
                <button className="btn btn-ocean btn-sm" type="submit">Salvar</button>
                <button className="btn btn-ghost btn-sm" type="button" onClick={() => setEditingParticipanteId(null)}>Cancelar</button>
              </form>
            ) : (
              <div key={p.id} className="team-row">
                {p.cabeca_de_chave && <span className="seed-tag">Cabeça de chave</span>}
                <span className="tname">{participanteNome(p.id)}</span>
                <button className="icon-btn" onClick={() => openEditParticipante(p)} title="Editar dupla (troca atleta)">
                  ✏️
                </button>
                {(!locked || (torneio && !teamIdsInDraw(torneio).has(p.id) && etapa.status !== 'finalizada')) && (
                  <button className="icon-btn" onClick={() => handleRemoveParticipante(p.id)} title="Remover">
                    ✕
                  </button>
                )}
              </div>
            )
          )}
        </div>
        {locked && (
          <div className="warning-box" style={{ marginTop: 10 }}>
            O torneio já começou. Você pode trocar os atletas de uma dupla (✏️) a qualquer momento — a troca vale em todos os jogos. Também pode adicionar uma dupla nova (fora da chave) e, nos formatos eliminatórios, colocá-la no lugar de um BYE (veja o quadro “BYEs da chave” abaixo).
          </div>
        )}
        {(
          <form onSubmit={handleAddParticipante} className="add-team-form">
            <select value={pForm.atleta1_id} onChange={(e) => setPForm({ ...pForm, atleta1_id: e.target.value })} required>
              <option value="">Atleta 1</option>
              {atletas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nome}
                </option>
              ))}
            </select>
            <select value={pForm.atleta2_id} onChange={(e) => setPForm({ ...pForm, atleta2_id: e.target.value })}>
              <option value="">Atleta 2 (opcional)</option>
              {atletas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nome}
                </option>
              ))}
            </select>
            <label className="chk-wrap">
              <input
                type="checkbox"
                checked={pForm.cabeca_de_chave}
                onChange={(e) => setPForm({ ...pForm, cabeca_de_chave: e.target.checked })}
              />{' '}
              Cabeça de chave
            </label>
            <button className="btn btn-ocean btn-sm" type="submit" disabled={busy}>
              + Adicionar dupla
            </button>
          </form>
        )}
      </div>

      {locked && torneio && listByeSlots(torneio).length > 0 && (
        <div className="card">
          <h2 className="section-title">BYEs da chave</h2>
          {etapa.status === 'finalizada' ? (
            <div className="empty-hint">Reabra a etapa para trocar um BYE por uma dupla.</div>
          ) : (
            <>
              <p style={{ margin: '0 0 10px', fontSize: 14 }}>
                Chegou uma dupla depois do sorteio? Cadastre ela em “+ Adicionar dupla” e escolha aqui qual BYE ela ocupa.
              </p>
              {(() => {
                const inDraw = teamIdsInDraw(torneio);
                const livres = participantes.filter((p) => !inDraw.has(p.id));
                return listByeSlots(torneio).map((slot) => (
                  <div key={slot.byeId} className="add-team-form" style={{ alignItems: 'center' }}>
                    <span className="tname">
                      BYE contra {slot.opponentId && !isByeId(slot.opponentId) ? participanteNome(slot.opponentId) : '—'}
                      {slot.hasResult ? ' (resultado lançado manualmente)' : ''}
                    </span>
                    <select
                      value={byeChoice[slot.byeId] || ''}
                      onChange={(e) => setByeChoice({ ...byeChoice, [slot.byeId]: e.target.value })}
                    >
                      <option value="">{livres.length ? 'Escolha a dupla' : 'Nenhuma dupla livre — adicione uma'}</option>
                      {livres.map((p) => (
                        <option key={p.id} value={p.id}>{participanteNome(p.id)}</option>
                      ))}
                    </select>
                    <button className="btn btn-ocean btn-sm" type="button" onClick={() => handleColocarNoBye(slot)}>
                      Colocar no BYE
                    </button>
                  </div>
                ));
              })()}
            </>
          )}
        </div>
      )}

      {estForm && (
        <div className="card">
          <h2 className="section-title">⏱️ Estimativa de duração</h2>
          <div className="grid2">
            <div className="field">
              <label className="field-label">Nível da categoria</label>
              <select
                value={estForm.nivel}
                onChange={(e) => {
                  const n = NIVEIS.find((x) => x.k === e.target.value);
                  setEstForm({ ...estForm, nivel: e.target.value, tempo: n && n.min ? n.min : estForm.tempo });
                }}
              >
                <option value="">Selecione…</option>
                {NIVEIS.map((n) => (
                  <option key={n.k} value={n.k}>{n.nome}{n.min ? ` (${n.min} min)` : ''}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label className="field-label">Tempo médio por jogo (min)</label>
              <input
                type="number"
                min="1"
                value={estForm.tempo}
                onChange={(e) => setEstForm({ ...estForm, tempo: e.target.value, nivel: 'personalizado' })}
              />
            </div>
            <div className="field">
              <label className="field-label">Quadras disponíveis</label>
              <input type="number" min="1" value={estForm.quadras} onChange={(e) => setEstForm({ ...estForm, quadras: e.target.value })} />
            </div>
          </div>
          {estimativa ? (
            <div style={{ marginTop: 12, background: 'var(--n-cream)', padding: 12, borderRadius: 10 }}>
              <div style={{ fontSize: 22, fontWeight: 700 }}>⏱️ {fmtDur(estimativa.minutos)}</div>
              <div style={{ opacity: 0.8, marginBottom: 8 }}>
                {estimativa.jogos} jogos · {estimativa.slots} horário{estimativa.slots > 1 ? 's' : ''} de jogo · {estQuadras} quadra{estQuadras > 1 ? 's' : ''} · {estTempo} min/jogo
              </div>
              {estimativa.phases.length > 1 &&
                estimativa.phases.map((p) => (
                  <div key={p.nome} style={{ fontSize: 14 }}>
                    {p.nome}: {p.jogos} jogos · {fmtDur(p.minutos)}
                  </div>
                ))}
              <div style={{ fontSize: 12, opacity: 0.65, marginTop: 8 }}>
                Cálculo com {participantes.length} duplas (jogos contra BYE não contam), sem intervalos entre fases e com as quadras sempre ocupadas. Se mudar duplas, formato ou classificados, a estimativa se atualiza.
              </div>
            </div>
          ) : (
            <div className="empty-hint" style={{ marginTop: 10 }}>
              Informe o tempo médio e as quadras (e tenha ao menos 2 duplas) para ver a estimativa.
            </div>
          )}
          <div style={{ marginTop: 10, display: 'flex', gap: 10, alignItems: 'center' }}>
            <button className="btn btn-primary" onClick={handleSaveEstimativa}>Salvar</button>
            {estSaved && <span>{estSaved}</span>}
          </div>
        </div>
      )}

      {!locked && etapa.formato !== 'eliminatoria_simples' && etapa.formato !== 'dupla_eliminatoria_ate_semi' && (
        <div className="card">
          <h2 className="section-title">Configuração do sorteio</h2>
          <div className="grid2">
            <div className="field">
              <label className="field-label">Número de grupos</label>
              <input
                type="number"
                min="1"
                value={numGroups}
                onChange={(e) => setNumGroups(Math.max(1, parseInt(e.target.value) || 1))}
              />
            </div>
            <div className="field">
              <label className="field-label">Classificados por grupo</label>
              <input
                type="number"
                min="1"
                value={qualifiersPerGroup}
                onChange={(e) => setQualifiersPerGroup(Math.max(1, parseInt(e.target.value) || 1))}
              />
            </div>
          </div>
          {etapa.formato === 'grupos_eliminatoria' && (
            <div style={{ marginTop: 12 }}>
              <label className="chk-wrap">
                <input type="checkbox" checked={extraEnabled} onChange={(e) => setExtraEnabled(e.target.checked)} />{' '}
                Classificar também os melhores {qualifiersPerGroup + 1}ºs colocados
              </label>
              {extraEnabled && (
                <div className="field" style={{ marginTop: 8, maxWidth: 260 }}>
                  <label className="field-label">Quantos melhores {qualifiersPerGroup + 1}ºs avançam (de {numGroups} grupo{numGroups > 1 ? 's' : ''})</label>
                  <input
                    type="number"
                    min="1"
                    max={numGroups}
                    value={extraQualifiers}
                    onChange={(e) => setExtraQualifiers(Math.max(1, Math.min(numGroups, parseInt(e.target.value) || 1)))}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {!locked && (
        <div className="footer-actions">
          <button
            className="btn btn-primary"
            onClick={handleDraw}
            disabled={participantes.length < 2 || (etapa.formato === 'dupla_eliminatoria_ate_semi' && participantes.length < 8)}
          >
            🎲 Realizar sorteio
          </button>
        </div>
      )}
      {!locked && etapa.formato === 'dupla_eliminatoria_ate_semi' && participantes.length > 0 && participantes.length < 8 && (
        <div className="warning-box">Esse formato exige pelo menos 8 duplas (hoje tem {participantes.length}). Cadastre mais duplas ou troque o formato da etapa.</div>
      )}

      {torneio && torneio.groups && torneio.groups.length > 0 && (
        <>
          <h2 className="section-title">Fase de grupos</h2>
          <div className="groups-grid">
            {torneio.groups.map((g) => {
              const standings = computeStandings(g, torneio.groupMatches, TIEBREAK);
              const matches = torneio.groupMatches.filter((m) => m.groupId === g.id);
              return (
                <div className="card group-card" key={g.id}>
                  <h3>{g.name}</h3>
                  <table className="standings">
                    <thead>
                      <tr>
                        <th>Dupla</th>
                        <th>J</th>
                        <th>V</th>
                        <th>Sets</th>
                        <th>Saldo</th>
                        <th>Pontos</th>
                      </tr>
                    </thead>
                    <tbody>
                      {standings.map((t, i) => (
                        <tr key={t.id} className={i < (torneio.qualifiersPerGroup || qualifiersPerGroup) || extraIds.has(t.id) ? 'qualified' : ''}>
                          <td>{participanteNome(t.id)}</td>
                          <td>{t.jogos}</td>
                          <td>{t.vitorias}</td>
                          <td>
                            {t.setsPro}-{t.setsContra}
                          </td>
                          <td>
                            {t.saldoSets > 0 ? '+' : ''}
                            {t.saldoSets}
                          </td>
                          <td>
                            {t.saldoPontos > 0 ? '+' : ''}
                            {t.saldoPontos}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div style={{ marginTop: 12 }}>
                    {matches.map((m) => (
                      <MatchRow
                        key={m.id}
                        m={m}
                        participanteNome={participanteNome}
                        editing={editingMatchId === m.id}
                        editingSets={editingSets}
                        setEditingSets={setEditingSets}
                        onEdit={() => openEdit(m.id)}
                        onCancel={() => setEditingMatchId(null)}
                        onSave={() => saveMatch(m.id, false)}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
          {etapa.formato === 'grupos_eliminatoria' && !torneio.bracket && etapa.status !== 'finalizada' && (
            <div className="card">
              <h3 style={{ margin: '0 0 8px' }}>Quem se classifica (editável até gerar a fase eliminatória)</h3>
              <div className="grid2">
                <div className="field">
                  <label className="field-label">Classificados por grupo</label>
                  <input
                    type="number"
                    min="1"
                    value={torneio.qualifiersPerGroup || 2}
                    onChange={(e) => handleChangeClassificacao({ qualifiersPerGroup: Math.max(1, parseInt(e.target.value) || 1) })}
                  />
                </div>
                <div className="field">
                  <label className="field-label">Melhores {(torneio.qualifiersPerGroup || 2) + 1}ºs que também avançam (0 = nenhum)</label>
                  <input
                    type="number"
                    min="0"
                    max={torneio.groups.length}
                    value={torneio.extraQualifiers || 0}
                    onChange={(e) => handleChangeClassificacao({ extraQualifiers: Math.max(0, Math.min(torneio.groups.length, parseInt(e.target.value) || 0)) })}
                  />
                </div>
              </div>
            </div>
          )}
          {etapa.formato === 'grupos_eliminatoria' && !torneio.bracket && (
            <div className="footer-actions">
              <button className="btn btn-primary" onClick={handleGenKnockout}>
                🏆 Gerar fase eliminatória
              </button>
            </div>
          )}
          {etapa.formato === 'grupos_apenas' && etapa.status !== 'finalizada' && (
            <div className="footer-actions">
              <button className="btn btn-primary" onClick={handleFinalizar} disabled={busy}>
                ✅ Finalizar etapa e salvar ranking
              </button>
            </div>
          )}
        </>
      )}

      {torneio && torneio.doubleElim && (
        <>
          <h2 className="section-title">Chave principal (invictas)</h2>
          <div className="bracket-scroll">
            <div className="bracket">
              {torneio.doubleElim.winners.rounds.map((round, idx) => (
                <div className="round-col" key={'w' + idx}>
                  <div className="round-label">Rodada {idx + 1}</div>
                  {round.map((m) => (
                    <BracketMatchBox
                      key={m.id}
                      m={m}
                      participanteNome={participanteNome}
                      editingMatchId={editingMatchId}
                      editingSets={editingSets}
                      setEditingSets={setEditingSets}
                      openEdit={openEdit}
                      setEditingMatchId={setEditingMatchId}
                      onSave={() => saveMatch(m.id, true)}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>

          <h2 className="section-title">Repescagem</h2>
          <div className="bracket-scroll">
            <div className="bracket">
              {torneio.doubleElim.losers.rounds.map((round, idx) => (
                <div className="round-col" key={'l' + idx}>
                  <div className="round-label">Rodada {idx + 1}</div>
                  {round.map((m) => (
                    <BracketMatchBox
                      key={m.id}
                      m={m}
                      participanteNome={participanteNome}
                      editingMatchId={editingMatchId}
                      editingSets={editingSets}
                      setEditingSets={setEditingSets}
                      openEdit={openEdit}
                      setEditingMatchId={setEditingMatchId}
                      onSave={() => saveMatch(m.id, true)}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>

          {torneio.doubleElim.semifinals && (
            <>
              <h2 className="section-title">Semifinais</h2>
              <div className="groups-grid">
                {torneio.doubleElim.semifinals.map((m, i) => (
                  <div className="card" key={m.id} style={{ maxWidth: 320 }}>
                    <h3 style={{ fontFamily: 'Oswald', fontWeight: 700, fontStyle: 'italic', textTransform: 'uppercase', fontSize: 16, margin: '0 0 10px', color: 'var(--accent)' }}>
                      Semifinal {i + 1}
                    </h3>
                    <BracketMatchBox
                      m={m}
                      participanteNome={participanteNome}
                      editingMatchId={editingMatchId}
                      editingSets={editingSets}
                      setEditingSets={setEditingSets}
                      openEdit={openEdit}
                      setEditingMatchId={setEditingMatchId}
                      onSave={() => saveMatch(m.id, true)}
                    />
                  </div>
                ))}
              </div>
            </>
          )}

          {torneio.doubleElim.finalMatch && (
            <div className="card" style={{ maxWidth: 320 }}>
              <h3 style={{ fontFamily: 'Oswald', fontWeight: 700, fontStyle: 'italic', textTransform: 'uppercase', fontSize: 16, margin: '0 0 10px', color: 'var(--accent)' }}>
                🏁 Final
              </h3>
              <BracketMatchBox
                m={torneio.doubleElim.finalMatch}
                participanteNome={participanteNome}
                editingMatchId={editingMatchId}
                editingSets={editingSets}
                setEditingSets={setEditingSets}
                openEdit={openEdit}
                setEditingMatchId={setEditingMatchId}
                onSave={() => saveMatch(torneio.doubleElim.finalMatch.id, true)}
              />
            </div>
          )}

          {torneio.doubleElim.thirdPlaceMatch && (
            <div className="card" style={{ maxWidth: 320 }}>
              <h3 style={{ fontFamily: 'Oswald', fontWeight: 700, fontStyle: 'italic', textTransform: 'uppercase', fontSize: 16, margin: '0 0 10px', color: 'var(--accent)' }}>
                🥉 Disputa de 3º lugar
              </h3>
              <BracketMatchBox
                m={torneio.doubleElim.thirdPlaceMatch}
                participanteNome={participanteNome}
                editingMatchId={editingMatchId}
                editingSets={editingSets}
                setEditingSets={setEditingSets}
                openEdit={openEdit}
                setEditingMatchId={setEditingMatchId}
                onSave={() => saveMatch(torneio.doubleElim.thirdPlaceMatch.id, true)}
              />
            </div>
          )}

          {torneio.doubleElim.champion && etapa.status !== 'finalizada' && (
            <div className="champion-box">
              <div className="trophy">🏆</div>
              <div className="clabel">Campeão da etapa</div>
              <div className="cname">{participanteNome(torneio.doubleElim.champion)}</div>
              <div className="footer-actions" style={{ justifyContent: 'center', marginTop: 14 }}>
                <button className="btn btn-primary" onClick={handleFinalizar} disabled={busy}>
                  ✅ Salvar resultado final no ranking
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {torneio && torneio.bracket && (
        <>
          <h2 className="section-title">Eliminatórias</h2>
          <div className="bracket-scroll">
            <div className="bracket">
              {torneio.bracket.rounds.map((round, idx) => (
                <div className="round-col" key={idx}>
                  <div className="round-label">{roundLabel(Math.log2(torneio.bracket.rounds[0].length * 2), idx)}</div>
                  {round.map((m) => (
                    <div className="match-box" key={m.id}>
                      <JogoTag m={m} />
                      <div className={`side ${m.winner && m.winner === m.teamA ? 'winner' : ''} ${isByeId(m.teamA) ? 'bye' : ''}`}>
                        <SlotName m={m} side="a" name={m.teamA ? participanteNome(m.teamA) : null} />
                      </div>
                      <div className="vs-div"></div>
                      <div className={`side ${m.winner && m.winner === m.teamB ? 'winner' : ''} ${isByeId(m.teamB) ? 'bye' : ''}`}>
                        <SlotName m={m} side="b" name={m.teamB ? participanteNome(m.teamB) : null} />
                      </div>
                      <FwdLine m={m} />
                      {m.teamA && m.teamB && !m.winner && editingMatchId !== m.id && (
                        <span className="edit-link" onClick={() => openEdit(m.id)}>
                          ✏️ Resultado
                        </span>
                      )}
                      {m.teamA && m.teamB && m.winner && editingMatchId !== m.id && (
                        <span className="edit-link" onClick={() => openEdit(m.id)}>
                          ✏️ Editar
                        </span>
                      )}
                      {editingMatchId === m.id && (
                        <SetsForm
                          editingSets={editingSets}
                          setEditingSets={setEditingSets}
                          onSave={() => saveMatch(m.id, true)}
                          onCancel={() => setEditingMatchId(null)}
                        />
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
          {torneio.bracket.thirdPlaceMatch && (
            <div className="card" style={{ maxWidth: 320 }}>
              <h3 style={{ fontFamily: 'Oswald', fontWeight: 700, fontStyle: 'italic', textTransform: 'uppercase', fontSize: 16, margin: '0 0 10px', color: 'var(--accent)' }}>
                🥉 Disputa de 3º lugar
              </h3>
              <MatchRow
                m={torneio.bracket.thirdPlaceMatch}
                participanteNome={participanteNome}
                editing={editingMatchId === torneio.bracket.thirdPlaceMatch.id}
                editingSets={editingSets}
                setEditingSets={setEditingSets}
                onEdit={() => openEdit(torneio.bracket.thirdPlaceMatch.id)}
                onCancel={() => setEditingMatchId(null)}
                onSave={() => saveMatch(torneio.bracket.thirdPlaceMatch.id, true)}
              />
            </div>
          )}
          {torneio.champion && etapa.status !== 'finalizada' && (
            <div className="champion-box">
              <div className="trophy">🏆</div>
              <div className="clabel">Campeão da etapa</div>
              <div className="cname">{participanteNome(torneio.champion)}</div>
              <div className="footer-actions" style={{ justifyContent: 'center', marginTop: 14 }}>
                <button className="btn btn-primary" onClick={handleFinalizar} disabled={busy}>
                  ✅ Salvar resultado final no ranking
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
    </GraphContext.Provider>
  );
}

function BracketMatchBox({ m, participanteNome, editingMatchId, editingSets, setEditingSets, openEdit, setEditingMatchId, onSave }) {
  const editing = editingMatchId === m.id;
  return (
    <div className="match-box">
      <JogoTag m={m} />
      <div className={`side ${m.winner && m.winner === m.teamA ? 'winner' : ''} ${isByeId(m.teamA) ? 'bye' : ''}`}>
        <SlotName m={m} side="a" name={m.teamA ? participanteNome(m.teamA) : null} />
      </div>
      <div className="vs-div"></div>
      <div className={`side ${m.winner && m.winner === m.teamB ? 'winner' : ''} ${isByeId(m.teamB) ? 'bye' : ''}`}>
        <SlotName m={m} side="b" name={m.teamB ? participanteNome(m.teamB) : null} />
      </div>
      <FwdLine m={m} />
      {m.teamA && m.teamB && !m.winner && !editing && (
        <span className="edit-link" onClick={() => openEdit(m.id)}>✏️ Resultado</span>
      )}
      {m.teamA && m.teamB && m.winner && !editing && (
        <span className="edit-link" onClick={() => openEdit(m.id)}>✏️ Editar</span>
      )}
      {editing && (
        <SetsForm
          editingSets={editingSets}
          setEditingSets={setEditingSets}
          onSave={onSave}
          onCancel={() => setEditingMatchId(null)}
        />
      )}
    </div>
  );
}

function MatchRow({ m, participanteNome, editing, editingSets, setEditingSets, onEdit, onCancel, onSave }) {
  const isBye = !m.teamA || !m.teamB;
  const r = m.sets && m.sets.length ? computeSetsResult(m.sets) : null;
  return (
    <div className="match-row">
      <JogoTag m={m} />
      <div className="match-top">
        <div className="match-teams">
          {participanteNome(m.teamA)} <span style={{ color: '#aaa' }}>vs</span> {participanteNome(m.teamB)}
        </div>
        {r && (
          <div className="match-score">
            {r.setsA} x {r.setsB}
          </div>
        )}
        <div className={`match-status ${m.winner ? 'status-done' : 'status-pending'}`}>
          {m.winner ? 'Concluída' : isBye ? 'BYE' : 'Pendente'}
        </div>
      </div>
      {!isBye && !m.winner && !editing && (
        <button className="btn btn-sm btn-ghost" onClick={onEdit} style={{ marginTop: 6 }}>
          ✏️ Registrar resultado
        </button>
      )}
      {!isBye && m.winner && !editing && (
        <button className="btn btn-sm btn-ghost" onClick={onEdit} style={{ marginTop: 6 }}>
          ✏️ Editar resultado
        </button>
      )}
      {editing && <SetsForm editingSets={editingSets} setEditingSets={setEditingSets} onSave={onSave} onCancel={onCancel} />}
    </div>
  );
}

function SetsForm({ editingSets, setEditingSets, onSave, onCancel }) {
  function updateSet(i, side, val) {
    const copy = editingSets.map((s) => [...s]);
    copy[i][side] = parseInt(val) || 0;
    setEditingSets(copy);
  }
  return (
    <div className="sets-form">
      {editingSets.map((s, i) => (
        <div className="set-row" key={i}>
          <span>Set {i + 1}:</span>
          <input type="number" min="0" value={s[0]} onChange={(e) => updateSet(i, 0, e.target.value)} />
          <span>x</span>
          <input type="number" min="0" value={s[1]} onChange={(e) => updateSet(i, 1, e.target.value)} />
        </div>
      ))}
      <div className="sets-actions">
        <button className="btn btn-sm btn-ghost" onClick={() => setEditingSets([...editingSets, [0, 0]])}>
          + Set
        </button>
        <button className="btn btn-sm btn-ocean" onClick={onSave}>
          Salvar resultado
        </button>
        <button className="btn btn-sm btn-ghost" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
