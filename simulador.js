const _ = require("lodash");
const Game = require("./game.js");

class TestObserver {
  constructor(silencioso, registrarErro) {
    this.silencioso = silencioso;
    this.registrarErro = registrarErro;
    this.vencedores = null;
    this.linchamentosNoDia = 0;
  }

  log(msg) {
    if (!this.silencioso) console.log(msg);
  }

  update(evento, dados, jogo) {
    switch (evento) {
      case "papeis_distribuidos":
        this.log("\n=== PAPÉIS DISTRIBUÍDOS ===");
        jogo.jogadores.forEach((j) => {
          const extra = j.alvoExecutioner
            ? ` [Alvo: ${j.alvoExecutioner}]`
            : "";
          this.log(
            ` - ${j.jogador.nomeFicticio} (${j.jogador.nome}): ${j.papel.nome}${extra}`,
          );
        });
        break;

      case "dia_iniciou":
        this.linchamentosNoDia = 0;
        this.log(
          `\n☀️ DIA ${dados.dia} (Vivos: ${dados.jogadoresVivos.length})`,
        );
        if (dados.mortes.length > 0) {
          this.log(`   Mortes da noite: ${dados.mortes.join(", ")}`);
        }
        if (dados.resultadosPrivados?.length > 0) {
          dados.resultadosPrivados.forEach((r) => {
            this.log(
              `   [DM -> ${r.jogadorId}]: ${r.mensagem.replace(/\n/g, " ")}`,
            );

            // Checa se o Lookout viu a si mesmo como visitante
            if (r.mensagem.includes("Visitantes:\n")) {
              const dono = jogo.jogadores.find(
                (j) => j.jogador.id === r.jogadorId,
              );
              const visitantes = r.mensagem
                .split("Visitantes:\n")[1]
                .split("\n");
              if (dono && visitantes.includes(dono.jogador.nomeFicticio)) {
                this.registrarErro(
                  "lookout_auto_visita",
                  `Dia ${dados.dia}: ${dono.jogador.nomeFicticio}`,
                );
              }
            }
          });
        }
        break;

      case "noite_iniciou":
        this.log(`\n🌙 NOITE ${dados.dia}`);
        break;

      case "julgamento_finalizado":
        this.log(
          `   ⚖️ Julgamento: Culpado ${dados.culpado} x ${dados.inocente} Inocente`,
        );
        break;

      case "jogador_linchado":
        this.linchamentosNoDia++;
        if (this.linchamentosNoDia > 1) {
          this.registrarErro(
            "linchamento_duplicado",
            `Dia ${jogo.dia}: ${dados.jogadorMorto.jogador.nomeFicticio}`,
          );
        }
        this.log(
          `   🪓 Linchado: ${dados.jogadorMorto.jogador.nomeFicticio} (${dados.jogadorMorto.papel.nome})`,
        );
        break;

      case "mensagem_prisao": {
        this.log(
          `   [mensagem_prisao] ${dados.nomeRemetente} -> ${dados.destinatarioId}: ${dados.texto}`,
        );
        const dest = jogo.jogadores.find(
          (j) => j.jogador.id === dados.destinatarioId,
        );
        const ehJailor = dest?.papel.nome === "Jailor";
        const ehPrisioneiro =
          jogo.prisioneiro?.jogador.id === dados.destinatarioId;

        if (jogo.fase !== "noite") {
          this.registrarErro("chat_prisao_fora_da_noite", `Fase ${jogo.fase}`);
        } else if (!dest || dest.status !== "vivo") {
          this.registrarErro(
            "chat_prisao_para_morto",
            `Dest ID ${dados.destinatarioId}`,
          );
        } else if (!ehJailor && !ehPrisioneiro) {
          this.registrarErro("chat_prisao_terceiro", `Dest ${dest.papel.nome}`);
        }
        break;
      }

      case "mensagem_mafia": {
        this.log(
          `   [mensagem_mafia] ${dados.nomeRemetente} -> ${dados.destinatarioId}: ${dados.texto}`,
        );
        const dest = jogo.jogadores.find(
          (j) => j.jogador.id === dados.destinatarioId,
        );
        if (!dest || dest.status !== "vivo") {
          this.registrarErro(
            "chat_mafia_para_morto",
            `Dest ID ${dados.destinatarioId}`,
          );
        } else if (!dest.papel.alignment.startsWith("Mafia")) {
          this.registrarErro("chat_mafia_vazado", `Dest ${dest.papel.nome}`);
        } else if (jogo.prisioneiro?.jogador.id === dados.destinatarioId) {
          this.registrarErro(
            "chat_mafia_para_preso",
            `Dest ${dest.papel.nome}`,
          );
        }
        break;
      }

      case "executioner_venceu":
        this.log(
          `   🏆 Executioner venceu: ${dados.executioner.jogador.nomeFicticio}`,
        );
        break;

      case "executioner_virou_jester":
        this.log(`   🤡 Executioner (ID ${dados.jogadorId}) virou Jester!`);
        break;

      case "mafia_promovida":
        this.log(
          `   👑 Promoção da Máfia: ID ${dados.jogadorId} -> ${dados.novoPapel}`,
        );
        break;

      case "jester_linchado":
        this.log(
          `   🤣 Jester linchado! Eleitores: ${dados.eleitores
            .map((e) => e.jogador.nomeFicticio)
            .join(", ")}`,
        );
        break;

      case "jogo_finalizado":
        this.vencedores = dados.vencedores;
        this.log(`\n🏁 FIM DE JOGO! Vencedores: ${dados.vencedores}`);
        if (dados.vencedoresIndividuais?.length > 0) {
          this.log(`   Individuais: ${dados.vencedoresIndividuais.join(", ")}`);
        }
        break;
    }
  }
}

function rodarPartidaSimulada(
  numJogadores = 15,
  { maxDias = 25, silencioso = true } = {},
) {
  const erros = [];
  const registrarErro = (tipo, detalhe) => {
    erros.push({ tipo, detalhe: `${numJogadores}p | ${detalhe}` });
  };

  const game = new Game("sala-teste", `Simulação ${numJogadores}p`);
  const observer = new TestObserver(silencioso, registrarErro);
  game.addObserver(observer);

  // Desliga os timers reais para rodar tudo em milissegundos
  game.agendarProximaFase = () => {};

  const checarSincroniaVivos = (momento) => {
    const vivosPorStatus = game.jogadores.filter((j) => j.status === "vivo");
    if (vivosPorStatus.length !== game.jogadoresVivos.length) {
      registrarErro(
        "dessincronia_vivos",
        `${momento}: status=${vivosPorStatus.length} vs lista=${game.jogadoresVivos.length}`,
      );
    }
    if (game.jogadoresVivos.some((j) => j.status !== "vivo")) {
      registrarErro("morto_em_jogadoresVivos", momento);
    }
    game.jogadores.forEach((j) => {
      if (j.alertsRemaining !== undefined && j.alertsRemaining < 0) {
        registrarErro("alerta_negativo", `${momento}: ${j.papel.nome}`);
      }
      if (j.bulletsRemaining !== undefined && j.bulletsRemaining < 0) {
        registrarErro("bala_negativa", `${momento}: ${j.papel.nome}`);
      }
    });
    if (game.jailorExecutions < 0) {
      registrarErro("execucoes_negativas", momento);
    }
  };

  try {
    for (let i = 1; i <= numJogadores; i++) {
      game.addPlayer({ id: i, nome: `Bot${i}` });
    }

    game.startGame();

    if (game.estado !== "em_jogo") {
      registrarErro("falha_ao_iniciar", `estado=${game.estado}`);
      return { vencedores: null, dias: 0, timeout: false, erros };
    }

    // Valida alvo do Executioner logo após o sorteio
    const exec = game.jogadores.find((j) => j.papel.nome === "Executioner");
    if (exec) {
      const alvo = game.jogadores.find(
        (j) => j.jogador.nomeFicticio === exec.alvoExecutioner,
      );
      if (!alvo) {
        registrarErro("executioner_sem_alvo", `alvo=${exec.alvoExecutioner}`);
      } else if (["Jailor", "Mayor"].includes(alvo.papel.nome)) {
        registrarErro("executioner_alvo_proibido", alvo.papel.nome);
      } else if (!alvo.papel.alignment.startsWith("Town")) {
        registrarErro("executioner_alvo_nao_town", alvo.papel.nome);
      }
    }

    while (game.estado === "em_jogo" && game.dia < maxDias) {
      game.iniciarDia();
      if (game.estado !== "em_jogo") break;

      // Checa limpeza dos estados da noite anterior
      if (game.prisioneiro !== null)
        registrarErro("prisioneiro_nao_resetado", `Dia ${game.dia}`);
      if (game.jailorDecisao !== null)
        registrarErro("jailorDecisao_nao_resetada", `Dia ${game.dia}`);
      if (game.veteransOnAlert.size > 0)
        registrarErro("veteransOnAlert_nao_resetado", `Dia ${game.dia}`);
      if (game.seanceAlvos.size > 0)
        registrarErro("seanceAlvos_nao_resetado", `Dia ${game.dia}`);
      checarSincroniaVivos(`Inicio Dia ${game.dia}`);

      // Ações diurnas
      game.jogadoresVivos.forEach((p) => {
        if (!p.lastWill) {
          game.registrarLastWill(p.jogador.id, `Testamento de ${p.papel.nome}`);
        }
        if (
          p.papel.nome === "Mayor" &&
          !p.isMayorRevealed &&
          Math.random() < 0.3
        ) {
          game.revealMayor(p.jogador.id);
        }
        if (p.papel.nome === "Jailor") {
          const alvos = game.jogadoresVivos.filter(
            (j) => j.jogador.id !== p.jogador.id,
          );
          if (alvos.length > 0) {
            game.registrarPrisao(
              p.jogador.id,
              _.sample(alvos).jogador.nomeFicticio,
            );
          }
        }
      });

      // Medium morto tenta séance
      game.jogadores
        .filter((j) => j.status === "morto" && j.papel.nome === "Medium")
        .forEach((m) => {
          const alvo = _.sample(game.jogadoresVivos);
          if (alvo)
            game.registrarSeance(m.jogador.id, alvo.jogador.nomeFicticio);
        });

      // Votação a partir do Dia 2
      if (game.dia >= 2) {
        game.iniciarVotacao();
        const alvoVotacao = _.sample(game.jogadoresVivos);
        game.jogadoresVivos.forEach((p) => {
          if (p.jogador.id !== alvoVotacao.jogador.id) {
            game.registrarVoto(p.jogador.id, alvoVotacao.jogador.nomeFicticio);
          }
        });
        game.processarVotos();

        if (game.fase === "defesa") {
          game.iniciarJulgamento();
          game.jogadoresVivos.forEach((p) => {
            if (p.jogador.id !== game.jogadorEmJulgamento.jogador.id) {
              const veredito = _.sample([
                "culpado",
                "culpado",
                "inocente",
                "abster",
              ]);
              game.registrarVotoJulgamento(p.jogador.id, veredito);
            }
          });
          game.processarJulgamento();

          if (game.fase === "ultimas_palavras") {
            game.executarLinchamento();
            checarSincroniaVivos(`Pos-linchamento Dia ${game.dia}`);

            // Se Jailor ou prisioneiro foi linchado, a prisão precisa estar limpa
            if (game.prisioneiro) {
              const jailorVivo = game.jogadoresVivos.some(
                (j) => j.papel.nome === "Jailor",
              );
              if (!jailorVivo) {
                registrarErro(
                  "prisioneiro_com_jailor_morto",
                  `Dia ${game.dia}`,
                );
              }
              if (game.prisioneiro.status !== "vivo") {
                registrarErro("prisioneiro_morto_ativo", `Dia ${game.dia}`);
              }
            }
          }
        }
      }

      if (game.estado !== "em_jogo") break;
      if (game.fase !== "noite") game.iniciarNoite();

      // Haunt do Jester
      if (game.jesterLinchadoInfo?.eleitores.length > 0) {
        const vitima = _.sample(game.jesterLinchadoInfo.eleitores);
        game.registrarHaunt(
          game.jesterLinchadoInfo.jesterId,
          vitima.jogador.nomeFicticio,
        );
      }

      // Testa chats privados (incluindo tentativa de um Jailor morto, se houver)
      if (game.prisioneiro) {
        game.processarMensagemPrivada(
          game.prisioneiro.jogador.id,
          "Sou inocente!",
        );
      }
      const umMafioso = game.jogadoresVivos.find((j) =>
        j.papel.alignment.startsWith("Mafia"),
      );
      if (umMafioso) {
        game.processarMensagemPrivada(
          umMafioso.jogador.id,
          "Vamos atacar o Sheriff?",
        );
      }

      // Ações noturnas (tenta registrar até para preso, para validar a trava do game.js)
      game.jogadoresVivos.forEach((p) => {
        if (
          p.papel.nome === "Veteran" &&
          p.alertsRemaining > 0 &&
          Math.random() < 0.5
        ) {
          game.registrarAlerta(p.jogador.id);
        } else if (p.papel.temAcaoNoturna) {
          if (
            p.papel.nome === "Vigilante" &&
            (game.dia === 1 ||
              p.bulletsRemaining <= 0 ||
              game.vigilantesComCulpa.has(p.jogador.id))
          ) {
            return;
          }
          const possiveis = game.jogadoresVivos.filter((a) => {
            if (p.papel.nome === "Doctor") return true;
            if (a.jogador.id === p.jogador.id) return false;
            if (
              p.papel.alignment.startsWith("Mafia") &&
              a.papel.alignment.startsWith("Mafia")
            ) {
              return false;
            }
            return true;
          });
          if (possiveis.length > 0) {
            game.registrarAcaoNoturna(
              p.jogador.id,
              _.sample(possiveis).jogador.nomeFicticio,
            );
          }
        }
      });

      // Confirma que o prisioneiro não conseguiu registrar ação nem alerta
      if (game.prisioneiro) {
        const pid = game.prisioneiro.jogador.id;
        if (game.acoesNoturnas.has(pid)) {
          registrarErro(
            "preso_registrou_acao",
            `Dia ${game.dia} (${game.prisioneiro.papel.nome})`,
          );
        }
        if (game.veteransOnAlert.has(pid)) {
          registrarErro(
            "preso_ativou_alerta",
            `Dia ${game.dia} (${game.prisioneiro.papel.nome})`,
          );
        }
      }

      if (game.prisioneiro && Math.random() < 0.4) {
        const jailor = game.jogadoresVivos.find(
          (j) => j.papel.nome === "Jailor",
        );
        if (jailor) game.registrarExecucao(jailor.jogador.id);
      }
    }

    const timeout = game.estado !== "finalizado";
    const vivosRestantes = timeout
      ? game.jogadoresVivos.map((j) => `${j.papel.nome}`).join(" vs ")
      : null;

    return {
      vencedores: observer.vencedores,
      dias: game.dia,
      timeout,
      vivosRestantes,
      erros,
    };
  } catch (err) {
    const linha = err.stack?.split("\n")[1]?.trim() || "";
    registrarErro("excecao", `${err.name}: ${err.message} -> ${linha}`);
    return {
      vencedores: null,
      dias: game.dia,
      timeout: false,
      vivosRestantes: null,
      erros,
    };
  } finally {
    game.limparTimerFase();
    if (game.lobbyTimer) clearTimeout(game.lobbyTimer);
  }
}

function rodarEstresse(partidasPorFaixa = 50, min = 7, max = 15) {
  const inicio = Date.now();
  const tabela = [];
  const mapaErros = new Map();
  const timeouts = [];
  let totalPartidas = 0;

  for (let n = min; n <= max; n++) {
    const stats = {
      Qtd: n,
      Town: 0,
      Mafia: 0,
      SK: 0,
      Empate: 0,
      Timeout: 0,
      Erros: 0,
      DiasMed: 0,
    };
    let somaDias = 0;
    let finalizadas = 0;

    for (let i = 0; i < partidasPorFaixa; i++) {
      totalPartidas++;
      const res = rodarPartidaSimulada(n, { maxDias: 25, silencioso: true });

      if (res.erros.length > 0) {
        stats.Erros += res.erros.length;
        res.erros.forEach((e) => {
          if (!mapaErros.has(e.tipo)) {
            mapaErros.set(e.tipo, { qtd: 0, exemplo: e.detalhe });
          }
          mapaErros.get(e.tipo).qtd++;
        });
      }

      if (res.timeout) {
        stats.Timeout++;
        if (timeouts.length < 5) {
          timeouts.push(`${n}p (Dia ${res.dias}): ${res.vivosRestantes}`);
        }
      } else if (res.vencedores) {
        finalizadas++;
        somaDias += res.dias;
        if (res.vencedores === "A Cidade (Town)") stats.Town++;
        else if (res.vencedores === "A Máfia") stats.Mafia++;
        else if (res.vencedores === "O Serial Killer") stats.SK++;
        else {
          stats.Empate++;
          // console.log(`   [Empate ${n}p Dia ${res.dias}]: ${res.vencedores}`);
        }
      }
    }

    stats.DiasMed =
      finalizadas > 0 ? Number((somaDias / finalizadas).toFixed(1)) : 0;
    tabela.push(stats);
  }

  const duracaoMs = Date.now() - inicio;
  console.log(
    `\n=== STRESS TEST: ${totalPartidas} partidas (${min}p–${max}p) em ${duracaoMs}ms ===`,
  );
  console.table(tabela);

  if (mapaErros.size === 0) {
    console.log("✅ Nenhum erro de regra ou exceção encontrado.");
  } else {
    console.log("\n❌ Erros encontrados:");
    for (const [tipo, info] of mapaErros.entries()) {
      console.log(` - ${tipo}: ${info.qtd}x (ex.: ${info.exemplo})`);
    }
  }

  if (timeouts.length > 0) {
    console.log("\n⚠️ Possíveis impasses (não finalizaram em 25 dias):");
    timeouts.forEach((t) => console.log(` - ${t}`));
  }
}

// CLI:
// node simulador.js            -> 50 partidas por faixa (7 a 15 = 450 partidas)
// node simulador.js 200        -> 200 partidas por faixa (1800 partidas)
// node simulador.js --uma 15   -> 1 partida detalhada com 15 jogadores
const args = process.argv.slice(2);
if (args[0] === "--uma") {
  const n = Number(args[1]) || 15;
  rodarPartidaSimulada(n, { maxDias: 25, silencioso: false });
} else {
  const porFaixa = Number(args[0]) || 50;
  rodarEstresse(porFaixa, 7, 15);
}
