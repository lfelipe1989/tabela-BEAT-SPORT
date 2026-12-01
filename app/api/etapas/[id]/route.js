import { NextResponse } from 'next/server';
import { getSupabaseAdmin, isValidAdminPassword, authorizeEtapaAction } from '../../../../lib/supabaseAdmin';

export async function PATCH(req, { params }) {
  const scope = await authorizeEtapaAction(req, params.id);
  if (!scope) {
    return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
  }
  const body = await req.json();
  const supabaseAdmin = getSupabaseAdmin();
  const update = {};
  // Campos estruturais: só a senha de admin pode mexer.
  if (scope === 'admin') {
    if (body.nome !== undefined) update.nome = body.nome;
    if (body.modalidade !== undefined) update.modalidade = body.modalidade;
    if (body.formato !== undefined) update.formato = body.formato;
    if (body.data_evento !== undefined) update.data_evento = body.data_evento;
    if (body.disputa_terceiro !== undefined) update.disputa_terceiro = body.disputa_terceiro;
    const posInt = (v, max) => (v === null || v === '' ? null : Math.max(1, Math.min(max, parseInt(v) || 1)));
    if (body.nivel_jogo !== undefined) update.nivel_jogo = body.nivel_jogo ? String(body.nivel_jogo).slice(0, 40) : null;
    if (body.tempo_medio_jogo !== undefined) update.tempo_medio_jogo = posInt(body.tempo_medio_jogo, 240);
    if (body.quadras !== undefined) update.quadras = posInt(body.quadras, 50);
    if (body.modo_ranking !== undefined) {
      update.modo_ranking = body.modo_ranking;
      update.liga_id = body.modo_ranking === 'liga' ? body.liga_id || null : null;
    }
  }
  // Campos de "andamento do jogo": admin OU token de resultado podem mexer.
  if (body.status) update.status = body.status;
  if (body.estado_chaveamento !== undefined) update.estado_chaveamento = body.estado_chaveamento;
  const { error } = await supabaseAdmin.from('etapas').update(update).eq('id', params.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req, { params }) {
  if (!isValidAdminPassword(req)) {
    return NextResponse.json({ error: 'Senha inválida' }, { status: 401 });
  }
  const supabaseAdmin = getSupabaseAdmin();
  // etapa_participantes e etapa_resultados têm "on delete cascade" no
  // banco, então excluir a etapa já limpa tudo o que depende dela.
  const { error } = await supabaseAdmin.from('etapas').delete().eq('id', params.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
