const escaparMd = (texto) => texto.replace(/([_*`\[])/g, "\\$1");

const RESUMO_PAPEIS = {
  Jailor:
    "Durante a discussão, escolha alguém para prender (enviaremos os botões ou use /jail). À noite, converse em privado e, a partir da Noite 2, decida se executa (botão ou /execute). Você tem 3 execuções.",
  Sheriff: "À noite, interrogue alguém para saber se é suspeito (Máfia/SK).",
  Lookout: "À noite, vigie uma casa e veja quem visitou seu alvo.",
  Investigator:
    "À noite, investigue alguém para ver um grupo de 3–4 papéis possíveis.",
  Doctor:
    "À noite, cure um jogador (1 autocura por partida; não cura Mayor revelado).",
  "Tavern Keeper":
    "À noite, bloqueie a ação de um jogador (cuidado com o Serial Killer!).",
  Medium:
    "À noite, leia e responda aos mortos no privado. Se morrer, você ganha 1 sessão espiritual (botões ou /seance).",
  Vigilante:
    "A partir da Noite 2, atire em alguém (3 balas). Se matar Town, sucumbe à culpa.",
  Veteran:
    "À noite, escolha se fica em alerta (3 vezes) para atirar em todos que te visitarem.",
  Mayor:
    "Durante o dia, use o botão ou /reveal para revelar seu papel e fazer seu voto valer 3.",
  Godfather:
    "Lidera a Máfia. Parece inocente ao Sheriff e tem defesa básica. Sua ordem prevalece sobre o Mafioso.",
  Mafioso:
    "Executa os ataques da Máfia à noite e conversa com os aliados aqui no privado.",
  Framer: "À noite, incrimina um alvo para enganar Sheriff e Investigator.",
  "Serial Killer":
    "Mate todos. Tem defesa básica e ataca quem tentar te bloquear.",
  Executioner:
    "Faça a cidade linchar seu alvo durante o dia. Tem defesa básica.",
  Jester:
    "Engane a cidade para ser linchado e leve um eleitor junto na noite seguinte.",
};

class TelegramBotObserver {
  constructor(bot, chatId) {
    this.bot = bot;
    this.chatId = chatId;
    this.messageIdListaJogadores = null;
    this.lobbyMessageIds = [];
    this.votacaoMessageId = null;
    this.julgamentoMessageId = null;
    this.filasEnvio = new Map();
    const enfileirar = (destinatarioId, tarefa) => {
      const chave = String(destinatarioId);
      const anterior = this.filasEnvio.get(chave) || Promise.resolve();
      const proxima = anterior.then(tarefa).catch(() => null);
      this.filasEnvio.set(chave, proxima);
      proxima.then(() => {
        if (this.filasEnvio.get(chave) === proxima) {
          this.filasEnvio.delete(chave);
        }
      });
      return proxima;
    };

    this.bot = {
      sendMessage: (destinatarioId, texto, opcoes = {}) => {
        if (String(destinatarioId).startsWith("fake_")) {
          console.log(`[BOT FAKE ${destinatarioId}] ${texto}`);
          return Promise.resolve({ message_id: null });
        }
        return enfileirar(destinatarioId, () =>
          enviarComRetry(destinatarioId, texto, opcoes),
        );
      },
      editMessageText: (...args) =>
        bot.editMessageText(...args).catch((err) => {
          console.error("[ERRO editMessageText]", err.message);
          return null;
        }),
      deleteMessage: (...args) => bot.deleteMessage(...args).catch(() => null),
    };

    this.bufferChatDia = [];
    this.timerBufferChatDia = null;
    this.INTERVALO_BUFFER_MS = 4000;

    const enviarComRetry = async (destinatarioId, texto, opcoes = {}) => {
      try {
        return await bot.sendMessage(destinatarioId, texto, opcoes);
      } catch (err) {
        const retryAfter = err?.response?.body?.parameters?.retry_after;
        if (err?.response?.body?.error_code === 429 && retryAfter) {
          console.warn(`[429] Aguardando ${retryAfter}s para reenviar...`);
          await new Promise((r) => setTimeout(r, (retryAfter + 1) * 1000));
          return bot.sendMessage(destinatarioId, texto, opcoes).catch((e) => {
            console.error(
              `[ERRO retry sendMessage -> ${destinatarioId}]`,
              e.message,
            );
            return null;
          });
        }
        console.error(`[ERRO sendMessage -> ${destinatarioId}]`, err.message);
        return null;
      }
    };
  }

  update(evento, dados, jogo) {
    switch (evento) {
      case "sala_criada":
        this.bot
          .sendMessage(
            this.chatId,
            `A sala ${jogo.nome} foi criada. Use o botão para entrar.`,
            {
              reply_markup: {
                inline_keyboard: [
                  [
                    {
                      text: "Entrar na sala",
                      url: `https://t.me/${dados.usernameBot}?start=${dados.link}`,
                    },
                  ],
                ],
              },
            },
          )
          .then((msg) => {
            if (msg?.message_id) this.lobbyMessageIds.push(msg.message_id);
          });

        this.bot.sendMessage(this.chatId, `Jogadores: 0\n`).then((msg) => {
          this.messageIdListaJogadores = msg.message_id;
        });
        break;

      case "jogador_entrou":
        this.bot.sendMessage(
          dados.jogadorId,
          `Você entrou na sala ${jogo.nome}.`,
        );
        if (this.messageIdListaJogadores) {
          const textoLista =
            `Jogadores: ${jogo.jogadores.length}\n` +
            jogo.jogadores.map((j) => j.nome).join(`\n`);
          this.bot
            .editMessageText(textoLista, {
              chat_id: this.chatId,
              message_id: this.messageIdListaJogadores,
            })
            .catch(() => {});
        }
        break;

      case "sala_cheia":
        this.bot.sendMessage(dados.jogadorId, "A sala já está cheia.");
        break;

      case "jogador_ja_existe":
        this.bot.sendMessage(dados.jogadorId, "Você já está na sala.");
        break;

      case "falha_ao_iniciar":
        this.bot.sendMessage(
          this.chatId,
          `A sala ${jogo.nome} foi excluída por não ter atingido o número mínimo de jogadores.`,
        );

        this.lobbyMessageIds.forEach((id) => {
          this.bot
            .deleteMessage(this.chatId, id)
            .catch((err) =>
              console.log(
                "Não foi possível apagar a mensagem, talvez já tenha sido removida.",
              ),
            );
        });

        break;

      case "jogo_iniciando":
        this.bot.sendMessage(
          this.chatId,
          `O jogo já vai começar. Aguarde enquanto os papéis são distribuídos.`,
        );

        this.lobbyMessageIds.forEach((id) => {
          this.bot
            .deleteMessage(this.chatId, id)
            .catch((err) =>
              console.log(
                "Não foi possível apagar a mensagem, talvez já tenha sido removida.",
              ),
            );
        });

        break;

      case "papeis_distribuidos":
        jogo.jogadores.forEach((jogadorInfo) => {
          const jogador = jogadorInfo.jogador;
          const papel = jogadorInfo.papel;
          const nomeFicticio = jogador.nomeFicticio;

          let mensagem =
            `Olá, ${jogador.nome}!\n\n` +
            `Seu nome no jogo é: *${nomeFicticio}*.\n` +
            `Seu papel é: *${papel.nome}*.\n` +
            `Alinhamento: ${papel.alignment}.\n\n`;
          if (papel.nome === "Executioner" && jogadorInfo.alvoExecutioner) {
            mensagem += `Seu alvo é *${jogadorInfo.alvoExecutioner}*. Sua missão é fazer com que a cidade o linche!\n\n`;
          }
          if (papel.alignment.startsWith("Mafia")) {
            const aliados = jogo.jogadores
              .filter((j) => j.papel.alignment.startsWith("Mafia"))
              .map((j) => `- ${j.jogador.nomeFicticio} (${j.papel.nome})`)
              .join("\n");
            mensagem += `Membros da Máfia:\n${aliados}\n\n`;
          }
          if (RESUMO_PAPEIS[papel.nome]) {
            mensagem += `Como jogar: ${RESUMO_PAPEIS[papel.nome]}\n\n`;
          }
          mensagem += `Durante o dia, envie suas mensagens aqui no privado para falar anonimamente no grupo.\n\n`;
          mensagem += `Dicas: use /will \`texto\` para salvar seu testamento e /comandos para ver a lista de ações.\n\n`;
          mensagem += `Aguarde o início do primeiro dia.`;

          this.bot.sendMessage(jogador.id, mensagem, {
            parse_mode: "Markdown",
          });
        });
        this.bot.sendMessage(
          this.chatId,
          "Os papéis foram distribuídos! O jogo começa agora. Que se inicie o primeiro dia!",
        );
        break;

      case "dia_iniciou":
        const tempoDiscussao = dados.dia === 1 ? "30 segundos" : "2 minutos";
        let mensagemDia = `*Dia ${dados.dia}*\n\n`;
        if (dados.dia > 1 && dados.mortes.length > 0) {
          mensagemDia += `A noite passada foi agitada:\n\n`;
          dados.mortes.forEach((nomeMorto) => {
            const infoMorto = jogo.jogadores.find(
              (j) => j.jogador.nomeFicticio === nomeMorto,
            );
            mensagemDia += `💀 *${nomeMorto}* foi encontrado(a) morto(a).`;
            if (infoMorto) {
              mensagemDia += `\nPapel: *${infoMorto.papel.nome}*`;
              if (infoMorto.lastWill) {
                mensagemDia += `\n📜 *Testamento:*\n${escaparMd(infoMorto.lastWill)}`;
              }
            }
            mensagemDia += `\n\n`;
          });
        } else if (dados.dia > 1) {
          mensagemDia += "A noite foi calma e ninguém morreu.\n\n";
        }
        mensagemDia +=
          "Os seguintes jogadores estão vivos:\n" +
          dados.jogadoresVivos
            .map((j) => `- ${j.jogador.nomeFicticio}`)
            .join(`\n`);
        mensagemDia += `\n\nVocês têm ${tempoDiscussao} para discutir.`;
        this.bot.sendMessage(this.chatId, mensagemDia, {
          parse_mode: "Markdown",
        });

        if (dados.resultadosPrivados && dados.resultadosPrivados.length > 0) {
          dados.resultadosPrivados.forEach((resultado) => {
            this.bot.sendMessage(resultado.jogadorId, resultado.mensagem, {
              parse_mode: "Markdown",
            });
          });
        }

        jogo.jogadores.forEach((p) => {
          // Jailor recebe os alvos automaticamente na discussão
          if (p.status === "vivo" && p.papel.nome === "Jailor") {
            const alvosPrisao = dados.jogadoresVivos
              .filter((j) => j.jogador.id !== p.jogador.id)
              .map((alvo) => [
                {
                  text: alvo.jogador.nomeFicticio,
                  callback_data: `jail_${alvo.jogador.nomeFicticio}`,
                },
              ]);
            if (alvosPrisao.length > 0) {
              this.bot.sendMessage(
                p.jogador.id,
                `🔒 *Dia ${dados.dia} (Jailor)* — quem você quer prender esta noite? (Você também pode usar /jail durante a discussão.)`,
                {
                  parse_mode: "Markdown",
                  reply_markup: { inline_keyboard: alvosPrisao },
                },
              );
            }
          }

          // Mayor não revelado recebe botão para revelar
          if (
            p.status === "vivo" &&
            p.papel.nome === "Mayor" &&
            !p.isMayorRevealed
          ) {
            this.bot.sendMessage(
              p.jogador.id,
              "📣 Deseja se revelar como *Mayor* agora? (Ou use /reveal mais tarde.)",
              {
                parse_mode: "Markdown",
                reply_markup: {
                  inline_keyboard: [
                    [
                      {
                        text: "Revelar-se como Mayor",
                        callback_data: "revelar_mayor",
                      },
                    ],
                  ],
                },
              },
            );
          }

          // Medium morto recebe os botões de séance automaticamente
          if (
            p.status === "morto" &&
            p.papel.nome === "Medium" &&
            !jogo.mediumQueUsaramSeance.has(p.jogador.id)
          ) {
            const alvosSeance = dados.jogadoresVivos.map((alvo) => [
              {
                text: alvo.jogador.nomeFicticio,
                callback_data: `seance_${alvo.jogador.nomeFicticio}`,
              },
            ]);
            this.bot.sendMessage(
              p.jogador.id,
              "👻 Você está morto, mas tem 1 sessão espiritual. Escolha com quem falar esta noite (ou use /seance durante o dia):",
              { reply_markup: { inline_keyboard: alvosSeance } },
            );
          }
        });
        break;

      case "votacao_iniciou":
        this.descarregarBufferChatDia();
        if (this.votacaoMessageId) {
          this.bot
            .deleteMessage(this.chatId, this.votacaoMessageId)
            .catch(() => {});
        }

        const tecladoVotacao = dados.jogadoresVivos.map((j) => [
          {
            text: j.jogador.nomeFicticio,
            callback_data: `votar_${j.jogador.nomeFicticio}`,
          },
        ]);

        this.bot
          .sendMessage(
            this.chatId,
            "A votação começou! Escolham quem vocês querem levar a julgamento. Vocês têm 1 minuto.",
            {
              reply_markup: {
                inline_keyboard: tecladoVotacao,
              },
            },
          )
          .then((msg) => {
            if (msg?.message_id) this.votacaoMessageId = msg.message_id;
          });
        break;

      case "voto_registrado":
        // Opcional: Anunciar cada voto para tornar a votação aberta
        this.bot.sendMessage(
          this.chatId,
          `️️✔️ ${dados.votador} votou em ${dados.alvo}.`,
        );
        break;

      case "votacao_sem_julgamento":
        this.bot.sendMessage(
          this.chatId,
          "A votação terminou em empate ou ninguém recebeu votos suficientes. Ninguém irá a julgamento hoje.",
        );
        break;

      case "votacao_sem_votos":
        this.bot.sendMessage(
          this.chatId,
          "Ninguém votou hoje. A noite vai cair sem julgamento.",
        );
        break;

      case "defesa_iniciou":
        this.descarregarBufferChatDia();
        this.bot.sendMessage(
          this.chatId,
          `O povo de Salem decidiu! *${dados.acusado.jogador.nomeFicticio}* foi levado(a) à forca. 30 segundos para a defesa.`,
          { parse_mode: "Markdown" },
        );
        this.bot.sendMessage(
          dados.acusado.jogador.id,
          `Todos estão esperando você se defender! Fale por aqui, se quiser.`,
        );
        break;

      case "julgamento_iniciou":
        this.descarregarBufferChatDia();
        if (this.julgamentoMessageId) {
          this.bot
            .deleteMessage(this.chatId, this.julgamentoMessageId)
            .catch(() => {});
        }
        const tecladoJulgamento = [
          [
            { text: "Culpado", callback_data: `julgar_culpado` },
            { text: "Inocente", callback_data: `julgar_inocente` },
            { text: "Abster-se", callback_data: `julgar_abster` },
          ],
        ];
        this.bot
          .sendMessage(
            this.chatId,
            `O tempo de defesa acabou. Agora, votem. Qual o veredito para *${dados.acusado.jogador.nomeFicticio}*?`,
            {
              parse_mode: "Markdown",
              reply_markup: { inline_keyboard: tecladoJulgamento },
            },
          )
          .then((msg) => {
            if (msg?.message_id) this.julgamentoMessageId = msg.message_id;
          });
        break;

      case "erro_votacao":
        this.bot.sendMessage(dados.jogadorId, dados.motivo);
        break;

      case "voto_julgamento_registrado":
        // Anuncia que o jogador votou, mas não o voto (votação secreta)
        this.bot.sendMessage(this.chatId, `⚖️ ${dados.votador} votou.`);
        break;

      case "julgamento_finalizado":
        let resumoVotos = `Votação encerrada!\n\nCulpado: ${dados.culpado}\nInocente: ${dados.inocente}\n`;
        this.bot.sendMessage(this.chatId, resumoVotos);
        break;

      case "jogador_inocentado":
        this.bot.sendMessage(
          this.chatId,
          `O povo decidiu! *${dados.jogador.jogador.nomeFicticio}* foi considerado(a) inocente e desce da forca.`,
          { parse_mode: "Markdown" },
        );
        break;

      case "ultimas_palavras_iniciou":
        this.descarregarBufferChatDia();
        this.bot.sendMessage(
          this.chatId,
          `O povo decidiu! *${dados.acusado.jogador.nomeFicticio}* foi considerado(a) culpado(a)! 15 segundos para as últimas palavras.`,
          { parse_mode: "Markdown" },
        );
        this.bot.sendMessage(
          dados.acusado.jogador.id,
          `Todos estão esperando suas últimas palavras. Fale por aqui, se quiser.`,
        );
        break;

      case "jogador_linchado":
        this.descarregarBufferChatDia();
        const morto = dados.jogadorMorto;
        let mensagemMorte = `As últimas palavras foram ditas. *${morto.jogador.nomeFicticio}* foi linchado(a).\n\nSeu papel era: *${morto.papel.nome}*.`;
        if (morto.lastWill) {
          mensagemMorte += `\n\n📜 *Testamento:*\n${escaparMd(morto.lastWill)}`;
        }
        this.bot.sendMessage(this.chatId, mensagemMorte, {
          parse_mode: "Markdown",
        });
        break;

      case "last_will_salvo":
        this.bot.sendMessage(
          dados.jogadorId,
          `📜 Testamento atualizado:\n${dados.lastWill}`,
        );
        break;

      case "erro_last_will":
        this.bot.sendMessage(dados.jogadorId, dados.motivo);
        break;

      case "votacao_encerrada":
        this.bot.sendMessage(this.chatId, "A votação foi encerrada.");
        // Aqui você anunciaria quem foi o mais votado.
        break;

      case "noite_iniciou":
        this.descarregarBufferChatDia();
        // Mensagem para o grupo
        this.bot.sendMessage(
          this.chatId,
          `O sol se põe.\n\n` +
            `*Começa a noite ${dados.dia}*.\n\n` +
            `Se você tem uma ação noturna, use-a em seu chat privado comigo.\n` +
            `Vocês têm 1 minuto.`,
          { parse_mode: "Markdown" },
        );

        // Enviar mensagens privadas para papéis com ações
        dados.jogadoresVivos.forEach((jogadorInfo) => {
          if (
            jogo.prisioneiro &&
            jogo.prisioneiro.jogador.id === jogadorInfo.jogador.id
          ) {
            this.bot.sendMessage(
              jogadorInfo.jogador.id,
              `🔒 Você foi preso(a) pelo Jailor!\n` +
                `Vocês podem conversar anonimamente aqui no privado.\n` +
                `Você não poderá usar sua habilidade esta noite.`,
            );
            return;
          }

          if (jogadorInfo.papel.nome === "Jailor" && jogo.prisioneiro) {
            const podeExecutar = jogo.dia >= 2 && jogo.jailorExecutions > 0;
            const opcoes = podeExecutar
              ? {
                  parse_mode: "Markdown",
                  reply_markup: {
                    inline_keyboard: [
                      [
                        {
                          text: `⚔️ Executar ${jogo.prisioneiro.jogador.nomeFicticio}`,
                          callback_data: "executar_prisioneiro",
                        },
                      ],
                    ],
                  },
                }
              : { parse_mode: "Markdown" };

            const notaExec =
              jogo.dia < 2
                ? "\n*(Execuções ficam disponíveis a partir da Noite 2.)*"
                : "";

            this.bot.sendMessage(
              jogadorInfo.jogador.id,
              `🔒 Você está interrogando *${jogo.prisioneiro.jogador.nomeFicticio}*.\n` +
                `Execuções restantes: *${jogo.jailorExecutions}*.${notaExec}\n` +
                `Envie mensagens aqui no privado para conversar anonimamente.`,
              opcoes,
            );
            return;
          }
          // Lógica especial para o Veteran
          if (
            jogadorInfo.papel.nome === "Veteran" &&
            jogadorInfo.alertsRemaining > 0
          ) {
            this.bot.sendMessage(
              jogadorInfo.jogador.id,
              `Você tem ${jogadorInfo.alertsRemaining} alertas restantes. Deseja ficar em alerta esta noite?`,
              {
                reply_markup: {
                  inline_keyboard: [
                    [
                      {
                        text: "Sim, ficar em alerta",
                        callback_data: `habil_alerta`,
                      },
                    ],
                  ],
                },
              },
            );
          }

          // Lógica especial para o Vigilante
          else if (jogadorInfo.papel.nome === "Vigilante") {
            if (jogo.vigilantesComCulpa.has(jogadorInfo.jogador.id)) {
              this.bot.sendMessage(
                jogadorInfo.jogador.id,
                "A culpa impede você de atirar em mais pessoas.",
              );
            } else if (jogo.dia === 1) {
              this.bot.sendMessage(
                jogadorInfo.jogador.id,
                "Você recarrega sua arma, mas decide esperar um dia antes de usá-la.",
              );
            } else if (jogadorInfo.bulletsRemaining > 0) {
              const alvos = dados.jogadoresVivos
                .filter((alvo) => alvo.jogador.id !== jogadorInfo.jogador.id)
                .map((alvo) => [
                  {
                    text: alvo.jogador.nomeFicticio,
                    callback_data: `habil_${alvo.jogador.nomeFicticio}`,
                  },
                ]);
              this.bot.sendMessage(
                jogadorInfo.jogador.id,
                `Você tem ${jogadorInfo.bulletsRemaining} bala(s) restante(s).\n\n` +
                  `Escolha um alvo, se quiser atirar:`,
                { reply_markup: { inline_keyboard: alvos } },
              );
            } else {
              this.bot.sendMessage(
                jogadorInfo.jogador.id,
                "Você não tem mais balas.",
              );
            }
          }

          // Lógica para os outros papéis
          else if (jogadorInfo.papel.temAcaoNoturna) {
            let alvos = dados.jogadoresVivos
              .filter((alvo) => {
                if (alvo.jogador.id === jogadorInfo.jogador.id) return false;
                if (
                  jogadorInfo.papel.alignment.startsWith("Mafia") &&
                  alvo.papel.alignment.startsWith("Mafia")
                ) {
                  return false;
                }
                return true;
              })
              .map((alvo) => [
                {
                  text: alvo.jogador.nomeFicticio,
                  callback_data: `habil_${alvo.jogador.nomeFicticio}`,
                },
              ]);
            if (jogadorInfo.papel.nome === "Doctor") {
              alvos.unshift([
                {
                  text: "Curar a si mesmo",
                  callback_data: `habil_${jogadorInfo.jogador.nomeFicticio}`,
                },
              ]);
            }
            if (alvos.length > 0) {
              this.bot.sendMessage(
                jogadorInfo.jogador.id,
                "É noite. Escolha seu alvo:",
                { reply_markup: { inline_keyboard: alvos } },
              );
            } else {
              this.bot.sendMessage(
                jogadorInfo.jogador.id,
                "É noite, mas não há alvos disponíveis.",
              );
            }
          }
        });
        break;

      case "alerta_ativado":
        this.bot.sendMessage(
          dados.veteranId,
          `Você está em alerta! Você tem ${dados.remaining} alertas restantes.`,
        );
        break;

      case "acao_registrada":
        this.bot.sendMessage(
          dados.jogadorId,
          `Sua ação contra *${dados.nomeAlvo}* foi registrada.`,
          { parse_mode: "Markdown" },
        );
        break;

      case "erro_acao":
        this.bot.sendMessage(dados.jogadorId, dados.motivo);
        break;

      case "jogo_finalizado":
        this.descarregarBufferChatDia();
        let msgFim = "";
        if (dados.mortesFinais && dados.mortesFinais.length > 0) {
          msgFim += `💀 *Na última noite morreram:* ${dados.mortesFinais.join(", ")}\n\n`;
        }
        msgFim += `O jogo acabou!\n*Vencedores: ${dados.vencedores}*`;
        if (
          dados.vencedoresIndividuais &&
          dados.vencedoresIndividuais.length > 0
        ) {
          msgFim += `\n*Vencedores individuais:* ${dados.vencedoresIndividuais.join(", ")}`;
        }
        msgFim += `\n\n*Papéis da partida:*\n`;
        msgFim += jogo.jogadores
          .map((j) => {
            const icone = j.status === "vivo" ? "🙂" : "💀";
            return `${icone} *${j.jogador.nomeFicticio}* (${escaparMd(j.jogador.nome)}) — ${j.papel.nome}`;
          })
          .join("\n");
        this.bot.sendMessage(this.chatId, msgFim, { parse_mode: "Markdown" });
        break;

      case "executioner_venceu":
        this.bot.sendMessage(
          this.chatId,
          `🪓 *${dados.executioner.jogador.nomeFicticio}* era o *Executioner* e cumpriu seu objetivo de linchar seu alvo!`,
          { parse_mode: "Markdown" },
        );
        break;

      case "executioner_virou_jester":
        this.bot.sendMessage(
          dados.jogadorId,
          "Seu alvo morreu durante a noite! Sua obsessão te enlouqueceu e agora você é um *Jester*. Faça a cidade linchar você para vencer!",
          { parse_mode: "Markdown" },
        );
        break;

      case "mafia_promovida":
        this.bot.sendMessage(
          dados.jogadorId,
          `O chefe anterior caiu. Você foi promovido a *${dados.novoPapel}*!`,
          { parse_mode: "Markdown" },
        );
        break;

      case "jester_linchado":
        this.bot.sendMessage(
          this.chatId,
          `🤣 O Jester se vingará do túmulo! 🤣`,
        );

        const tecladoHaunt = dados.eleitores.map((alvo) => [
          {
            text: alvo.jogador.nomeFicticio,
            callback_data: `haunt_${alvo.jogador.nomeFicticio}`,
          },
        ]);

        if (tecladoHaunt.length > 0) {
          this.bot.sendMessage(
            dados.jesterId,
            "Sua hora chegou! Escolha um dos jogadores que " +
              "votaram contra você para levar junto para o túmulo:",
            { reply_markup: { inline_keyboard: tecladoHaunt } },
          );
        } else {
          this.bot.sendMessage(
            dados.jesterId,
            "Parece que ninguém votou contra você. O " +
              "destino escolherá uma vítima aleatória.",
          );
        }
        break;

      case "haunt_registrado":
        this.bot.sendMessage(
          dados.jesterId,
          `Sua escolha foi registrada. *${dados.alvoNome}* sentirá sua ira.`,
          { parse_mode: "Markdown" },
        );
        break;

      case "prisao_sucesso":
        let avisoExec;
        if (jogo.dia < 2) {
          avisoExec =
            "Na Noite 1 você só pode interrogar (execuções liberam a partir da Noite 2).";
        } else if (jogo.jailorExecutions > 0) {
          avisoExec = `À noite, use o botão ou /execute se decidir matá-lo(a) (${jogo.jailorExecutions} restante(s)).`;
        } else {
          avisoExec = "Você não tem mais execuções restantes.";
        }

        // Mensagem para o Jailor
        this.bot.sendMessage(
          dados.jailor.jogador.id,
          `Você prendeu *${dados.prisioneiro.jogador.nomeFicticio}*.\n` +
            `Vocês podem conversar anonimamente durante a noite.\n` +
            `${avisoExec}`,
          { parse_mode: "Markdown" },
        );
        break;

      case "prisao_falhou":
        this.bot.sendMessage(
          dados.jogadorId,
          "Ação falhou. Ou você não é o Jailor, ou o alvo não foi encontrado.",
        );
        break;

      case "execucao_registrada":
        this.bot.sendMessage(
          dados.jailorId,
          "Sua decisão de executar o prisioneiro foi registrada.",
        );
        break;

      case "mensagem_prisao":
        this.bot.sendMessage(
          dados.destinatarioId,
          `*${dados.nomeRemetente}:* ${dados.texto}`,
          { parse_mode: "Markdown" },
        );
        break;

      case "mensagem_mafia":
        this.bot.sendMessage(
          dados.destinatarioId,
          `🔫 *${dados.nomeRemetente}:* ${dados.texto}`,
          { parse_mode: "Markdown" },
        );
        break;

      case "mayor_revealed":
        this.bot.sendMessage(
          this.chatId,
          `*REVELAÇÃO DE CARGO!*\n\n` +
            `*${dados.mayor.jogador.nomeFicticio}* revelou-se como o *Mayor*!\n\n` +
            `Seus votos agora contam como 3.`,
          { parse_mode: "Markdown" },
        );
        break;

      case "seance_registrada":
        this.bot.sendMessage(
          dados.mediumId,
          `Você escolheu fazer um contato espiritual com *${dados.alvoNome}*. Você falará com ele(a) esta noite.`,
          { parse_mode: "Markdown" },
        );
        break;

      case "seance_iniciada":
        this.bot.sendMessage(
          dados.alvoId,
          "Um Medium está tentando falar com você do além... Você pode responder diretamente nesta conversa.",
        );
        break;

      case "mensagem_chat_mortos":
        this.bot.sendMessage(
          dados.destinatarioId,
          `👻 *${dados.nomeRemetente}:* ${dados.texto}`,
          { parse_mode: "Markdown" },
        );
        break;

      case "mensagem_seance":
        this.bot.sendMessage(
          dados.destinatarioId,
          `🗣️ *${dados.nomeRemetente}:* ${dados.texto}`,
          { parse_mode: "Markdown" },
        );
        break;

      case "exibir_alvos_prisao":
        const tecladoPrisao = dados.alvos.map((alvo) => [
          {
            text: alvo.jogador.nomeFicticio,
            callback_data: `jail_${alvo.jogador.nomeFicticio}`,
          },
        ]);

        if (tecladoPrisao.length > 0) {
          this.bot.sendMessage(
            dados.jailorId,
            "Quem você deseja prender esta noite?",
            {
              reply_markup: {
                inline_keyboard: tecladoPrisao,
              },
            },
          );
        } else {
          this.bot.sendMessage(dados.jailorId, "Não há ninguém para prender.");
        }
        break;

      case "exibir_alvos_seance":
        const tecladoSeance = dados.alvos.map((alvo) => [
          {
            text: alvo.jogador.nomeFicticio,
            callback_data: `seance_${alvo.jogador.nomeFicticio}`,
          },
        ]);

        if (tecladoSeance.length > 0) {
          this.bot.sendMessage(
            dados.mediumId,
            "Com quem você deseja falar do além?",
            {
              reply_markup: {
                inline_keyboard: tecladoSeance,
              },
            },
          );
        } else {
          this.bot.sendMessage(
            dados.mediumId,
            "Não há ninguém vivo para contatar.",
          );
        }
        break;

      case "mensagem_chat_dia":
        this.bufferChatDia.push(dados);
        if (!this.timerBufferChatDia) {
          this.timerBufferChatDia = setTimeout(
            () => this.descarregarBufferChatDia(),
            this.INTERVALO_BUFFER_MS,
          );
        }
        break;
    }
  }

  descarregarBufferChatDia() {
    if (this.timerBufferChatDia) {
      clearTimeout(this.timerBufferChatDia);
      this.timerBufferChatDia = null;
    }
    if (this.bufferChatDia.length === 0) return;

    const itens = this.bufferChatDia;
    this.bufferChatDia = [];

    const blocos = [];
    for (const item of itens) {
      const ultimo = blocos[blocos.length - 1];
      if (
        ultimo &&
        ultimo.nomeRemetente === item.nomeRemetente &&
        ultimo.destaque === item.destaque
      ) {
        ultimo.linhas.push(escaparMd(item.texto));
      } else {
        blocos.push({
          nomeRemetente: item.nomeRemetente,
          destaque: item.destaque,
          linhas: [escaparMd(item.texto)],
        });
      }
    }

    const textosBlocos = blocos.map((b) => {
      const icone = b.destaque ? "🎙️" : "🗣️";
      const cabecalho = `${icone} *${b.nomeRemetente}:*`;
      return b.linhas.length === 1
        ? `${cabecalho} ${b.linhas[0]}`
        : `${cabecalho}\n${b.linhas.join("\n")}`;
    });

    let pacote = "";
    for (const bloco of textosBlocos) {
      const proximo = pacote ? `${pacote}\n\n${bloco}` : bloco;
      if (proximo.length > 3500) {
        if (pacote) {
          this.bot.sendMessage(this.chatId, pacote, { parse_mode: "Markdown" });
        }
        pacote = bloco;
      } else {
        pacote = proximo;
      }
    }
    if (pacote) {
      this.bot.sendMessage(this.chatId, pacote, { parse_mode: "Markdown" });
    }
  }
}

module.exports = TelegramBotObserver;
