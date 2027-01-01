require("dotenv").config();
const TOKEN = process.env.TELEGRAM_TOKEN;
const TelegramBot = require("node-telegram-bot-api");
const options = { polling: true };
const bot = new TelegramBot(TOKEN, options);
bot.on("polling_error", (err) => {
  console.log(`[Polling] ${err.code || "ERRO"}: ${err.message}`);
});

bot.setMyCommands([
  { command: "startclassic", description: "Cria uma sala (no grupo)" },
  { command: "jail", description: "Jailor: escolhe quem prender (discussão)" },
  { command: "execute", description: "Jailor: executa o prisioneiro (noite)" },
  { command: "reveal", description: "Mayor: revela seu papel (voto vale 3)" },
  { command: "seance", description: "Medium morto: escolhe alvo para sessão" },
  { command: "will", description: "Salva seu testamento (privado)" },
  { command: "comandos", description: "Lista os comandos do jogo" },
]);

bot.onText(/^\/comandos(?:@\w+)?$/i, (msg) => {
  bot
    .sendMessage(
      msg.chat.id,
      `*Comandos do Town of Salem*\n\n` +
        `• /startclassic — cria sala em um grupo\n` +
        `• /will \`texto\` — salva seu testamento (privado)\n` +
        `• /jail — *Jailor* prende alguém na discussão\n` +
        `• /execute — *Jailor* executa o prisioneiro à noite (a partir da Noite 2)\n` +
        `• /reveal — *Mayor* revela o papel (voto peso 3)\n` +
        `• /seance — *Medium* morto escolhe um vivo para conversar\n` +
        `• /comandos — mostra esta ajuda`,
      { parse_mode: "Markdown" },
    )
    .catch(() => {});
});

const usernameBot = "IamRogerbot";

const Game = require("./game.js");
const TelegramBotObserver = require("./telegramObserver.js");

const games = new Map();
const links = new Map();
const playerGames = new Map(); // Armazena groupId por playerId
const avisadosChatGrupos = new Set(); // Limpa

class GameManagerObserver {
  update(evento, dados, jogo) {
    if (evento === "jogo_finalizado" || evento === "falha_ao_iniciar") {
      games.delete(jogo.id);

      for (const [key, value] of links.entries()) {
        if (value === jogo.id) {
          links.delete(key);
          break;
        }
      }

      jogo.jogadores.forEach((p) => {
        const playerId = p.id || p.jogador.id;
        if (playerGames.has(playerId)) {
          playerGames.delete(playerId);
        }
        avisadosChatGrupos.delete(`${jogo.id}_${playerId}`);
      });

      console.log(`Jogo ${jogo.id} finalizado e removido da memória.`);
    }
  }
}

const gerarUid = () => {
  const timestamp = Date.now().toString(16);
  const randomNum = (Math.random() * 16).toString(16).split(".")[1];
  return timestamp + randomNum;
};

// COMANDOS

bot.onText(/^\/execute(?:@\w+)?$/i, (msg) => {
  const atorId = msg.from.id;

  if (msg.chat.type !== "private") return; // Comando apenas privado

  const groupId = playerGames.get(atorId);
  if (!groupId || !games.has(groupId)) return;

  const game = games.get(groupId);
  game.registrarExecucao(atorId);
});

bot.onText(/^\/jail(?:@\w+)?$/i, (msg) => {
  const atorId = msg.from.id;
  const groupId = playerGames.get(atorId);

  if (!groupId || !games.has(groupId)) {
    bot.sendMessage(atorId, "Você não está em um jogo ativo.");
    return;
  }

  const game = games.get(groupId);
  if (game.fase !== "discussao") {
    bot.sendMessage(
      atorId,
      "Você só pode escolher quem prender durante a fase de discussão do dia.",
    );
    return;
  }

  game.iniciarPrisao(atorId);
});

bot.onText(/^\/seance(?:@\w+)?$/i, (msg) => {
  const atorId = msg.from.id;
  const groupId = playerGames.get(atorId);
  if (!groupId || !games.has(groupId)) return;

  const game = games.get(groupId);
  if (game.fase === "noite") {
    bot.sendMessage(atorId, "Você só pode escolher um alvo durante o dia.");
    return;
  }

  game.iniciarSeance(atorId);
});

bot.onText(/^\/start(?:@\w+)? (.+)/i, (msg, match) => {
  const chatId = msg.chat.id;
  const link = match[1];
  const groupId = links.get(link);

  if (!groupId || !games.has(groupId)) {
    bot.sendMessage(chatId, "Link inválido ou sala não encontrada.");
    return;
  }

  const game = games.get(groupId);
  const jogador = { id: msg.from.id, nome: msg.from.first_name };

  // Apenas chamamos o método do jogo. A notificação é responsabilidade do jogo.
  game.addPlayer(jogador);
  playerGames.set(jogador.id, groupId);
});

bot.onText(/^\/startclassic(?:@\w+)?$/i, (msg) => {
  const chatId = msg.chat.id;
  const nomeSala = msg.chat.title;

  if (msg.chat.type !== "group" && msg.chat.type !== "supergroup") {
    bot.sendMessage(chatId, "Este comando só pode ser usado em grupos.");
    return;
  }

  if (games.has(chatId)) {
    bot.sendMessage(chatId, "Já existe uma sala nesse grupo");
    return;
  }

  const game = new Game(chatId, nomeSala);
  const telegramObserver = new TelegramBotObserver(bot, chatId);
  const gameManagerObserver = new GameManagerObserver();

  game.addObserver(telegramObserver);
  game.addObserver(gameManagerObserver);

  games.set(chatId, game);
  const link = gerarUid();
  links.set(link, chatId);
  game.notifyObservers("sala_criada", { link: link, usernameBot: usernameBot });
  game.startLobbyTimer(30000);
});

bot.onText(/^\/reveal(?:@\w+)?$/i, (msg) => {
  const atorId = msg.from.id;
  const groupId = playerGames.get(atorId) || msg.chat.id;

  if (!games.has(groupId)) {
    bot.sendMessage(atorId, "Você não está em um jogo ativo para se revelar.");
    return;
  }

  const game = games.get(groupId);
  game.revealMayor(atorId);
});

bot.onText(/^\/will(?:@\w+)?(?:\s+([\s\S]+))?/i, (msg, match) => {
  const atorId = msg.from.id;
  if (msg.chat.type !== "private") return;

  const groupId = playerGames.get(atorId);
  if (!groupId || !games.has(groupId)) {
    bot.sendMessage(atorId, "Você não está em um jogo ativo.");
    return;
  }

  const texto = match[1];
  if (!texto) {
    bot.sendMessage(
      atorId,
      "Use `/will seu texto aqui` para salvar seu testamento. Ele será revelado se você morrer.",
      { parse_mode: "Markdown" },
    );
    return;
  }

  const game = games.get(groupId);
  game.registrarLastWill(atorId, texto);
});

// EVENTS

bot.on("message", (msg) => {
  if (msg.text && msg.text.startsWith("/")) return;

  const remetenteId = msg.from.id;

  // Apaga mensagens de jogadores enviadas direto no grupo durante a partida
  if (msg.chat.type === "group" || msg.chat.type === "supergroup") {
    const game = games.get(msg.chat.id);
    if (game && game.estado === "em_jogo") {
      const estaNoJogo = game.jogadores.some(
        (j) => (j.jogador ? j.jogador.id : j.id) === remetenteId,
      );
      if (estaNoJogo) {
        bot.deleteMessage(msg.chat.id, msg.message_id).catch(() => {});
        const chave = `${msg.chat.id}_${remetenteId}`;
        if (!avisadosChatGrupos.has(chave)) {
          avisadosChatGrupos.add(chave);
          bot
            .sendMessage(
              remetenteId,
              "O O modo anônimo está ativo! Envie suas mensagens aqui no privado para eu repassar ao grupo com seu nome fictício.",
            )
            .catch(() => {});
        }
      }
    }
    return;
  }

  // Encaminha mensagens de texto enviadas no privado
  if (!msg.text) return;
  if (msg.chat.type === "private" && playerGames.has(remetenteId)) {
    const groupId = playerGames.get(remetenteId);
    const game = games.get(groupId);
    if (game) {
      game.processarMensagemPrivada(remetenteId, msg.text);
    }
  }
});

bot.on("callback_query", (callbackQuery) => {
  const msg = callbackQuery.message;
  const data = callbackQuery.data;
  const atorId = callbackQuery.from.id;

  if (data.startsWith("votar_") || data.startsWith("julgar_")) {
    const groupId = msg.chat.id;
    if (!games.has(groupId)) return;
    const game = games.get(groupId);
    if (data.startsWith("votar_")) {
      const alvoNome = data.substring(6);
      game.registrarVoto(atorId, alvoNome);
      bot.answerCallbackQuery(callbackQuery.id, {
        text: `Você votou em ${alvoNome}`,
      });
    } else if (data.startsWith("julgar_")) {
      const veredito = data.substring(7);
      game.registrarVotoJulgamento(atorId, veredito);
      bot.answerCallbackQuery(callbackQuery.id, {
        text: `Você votou: ${
          veredito.charAt(0).toUpperCase() + veredito.slice(1)
        }`,
      });
    }
  } else if (data.startsWith("habil_")) {
    if (data === "habil_alerta") {
      const groupId = playerGames.get(atorId);
      if (!groupId || !games.has(groupId)) return;
      const game = games.get(groupId);

      game.registrarAlerta(atorId);

      bot.editMessageText(`Você decidiu ficar em alerta.`, {
        chat_id: msg.chat.id,
        message_id: msg.message_id,
      });
      bot.answerCallbackQuery(callbackQuery.id);
      return; // Encerra aqui para não processar o código abaixo
    }

    // Lógica para habilidades com alvo
    const alvoNome = data.substring(6);
    const groupId = playerGames.get(atorId);
    if (!groupId || !games.has(groupId)) {
      bot.answerCallbackQuery(callbackQuery.id, {
        text: "Erro: Não foi possível encontrar seu jogo.",
      });
      return;
    }
    const game = games.get(groupId);
    game.registrarAcaoNoturna(atorId, alvoNome);
    bot.editMessageText(`Você escolheu usar sua habilidade em *${alvoNome}*.`, {
      chat_id: msg.chat.id,
      message_id: msg.message_id,
      parse_mode: "Markdown",
    });
    bot.answerCallbackQuery(callbackQuery.id);
  } else if (data.startsWith("jail_") || data.startsWith("seance_")) {
    const groupId = playerGames.get(atorId);
    if (!groupId || !games.has(groupId)) return;
    const game = games.get(groupId);

    const tipoAcao = data.split("_")[0];
    const alvoNome = data.substring(tipoAcao.length + 1);

    if (tipoAcao === "jail") {
      game.registrarPrisao(atorId, alvoNome);
    } else if (tipoAcao === "seance") {
      game.registrarSeance(atorId, alvoNome);
    }

    // Edita a mensagem para dar feedback e remover os botões
    bot.editMessageText(`Você selecionou *${alvoNome}*.`, {
      chat_id: msg.chat.id,
      message_id: msg.message_id,
      parse_mode: "Markdown",
    });
    bot.answerCallbackQuery(callbackQuery.id);
  } else if (data.startsWith("haunt_")) {
    const alvoNome = data.substring(6);
    const groupId = playerGames.get(atorId);
    if (!groupId || !games.has(groupId)) return;
    const game = games.get(groupId);

    game.registrarHaunt(atorId, alvoNome);

    bot.editMessageText(
      `Você escolheu assombrar *${alvoNome}*. Sua vingança será feita.`,
      {
        chat_id: msg.chat.id,
        message_id: msg.message_id,
        parse_mode: "Markdown",
      },
    );
    bot.answerCallbackQuery(callbackQuery.id);
  } else if (data === "executar_prisioneiro") {
    const groupId = playerGames.get(atorId);
    if (!groupId || !games.has(groupId)) return;
    const game = games.get(groupId);

    if (game.registrarExecucao(atorId)) {
      bot
        .editMessageReplyMarkup(
          { inline_keyboard: [] },
          { chat_id: msg.chat.id, message_id: msg.message_id },
        )
        .catch(() => {});
    }
    bot.answerCallbackQuery(callbackQuery.id);
  } else if (data === "revelar_mayor") {
    const groupId = playerGames.get(atorId) || msg.chat.id;
    if (!games.has(groupId)) return;
    const game = games.get(groupId);

    if (game.revealMayor(atorId)) {
      bot
        .editMessageReplyMarkup(
          { inline_keyboard: [] },
          { chat_id: msg.chat.id, message_id: msg.message_id },
        )
        .catch(() => {});
    }
    bot.answerCallbackQuery(callbackQuery.id);
  }
});

if (process.env.DEV_MODE === "true") {
  const sortear = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  const ehFake = (id) => String(id).startsWith("fake_");
  const pegarJogoDoComando = (msg) => {
    const groupId = games.has(msg.chat.id)
      ? msg.chat.id
      : playerGames.get(msg.from.id);
    return groupId ? games.get(groupId) : null;
  };

  bot.onText(/^\/addbots(?:@\w+)?(?:\s+(\d+))?/, async (msg, match) => {
    const game = games.get(msg.chat.id);
    if (!game || game.estado !== "lobby") {
      bot.sendMessage(
        msg.chat.id,
        "Crie uma sala com /startclassic antes de usar /addbots.",
      );
      return;
    }

    const qtd = Number(match[1]) || 6;
    const base = Date.now();
    for (let i = 1; i <= qtd; i++) {
      if (game.jogadores.length >= game.maxJogadores) break;
      game.addPlayer({ id: `fake_${base}_${i}`, nome: `Bot${i}` });
      await esperar(250); // Atualiza a lista do lobby sem estourar o limite do Telegram
    }
  });

  bot.onText(/^\/pular(?:@\w+)?$/, (msg) => {
    const game = pegarJogoDoComando(msg);
    if (!game) {
      bot.sendMessage(msg.chat.id, "Nenhum jogo ativo encontrado.");
      return;
    }
    if (!game.pularFase()) {
      bot.sendMessage(msg.chat.id, "Não há fase agendada para pular agora.");
    }
  });

  bot.onText(/^\/botacao(?:@\w+)?$/, (msg) => {
    const game = pegarJogoDoComando(msg);
    if (!game || game.estado !== "em_jogo") {
      bot.sendMessage(msg.chat.id, "Nenhum jogo em andamento.");
      return;
    }

    const fakesVivos = game.jogadoresVivos.filter((p) => ehFake(p.jogador.id));

    if (game.fase === "discussao") {
      fakesVivos.forEach((p) => {
        if (p.papel.nome === "Jailor") {
          const alvos = game.jogadoresVivos.filter(
            (j) => j.jogador.id !== p.jogador.id,
          );
          if (alvos.length > 0) {
            game.registrarPrisao(
              p.jogador.id,
              sortear(alvos).jogador.nomeFicticio,
            );
          }
        }
        if (
          p.papel.nome === "Mayor" &&
          !p.isMayorRevealed &&
          Math.random() < 0.25
        ) {
          game.revealMayor(p.jogador.id);
        }
      });
      game.jogadores
        .filter(
          (j) =>
            j.status === "morto" &&
            ehFake(j.jogador.id) &&
            j.papel.nome === "Medium" &&
            !game.mediumQueUsaramSeance.has(j.jogador.id),
        )
        .forEach((m) => {
          const alvo = sortear(game.jogadoresVivos);
          if (alvo)
            game.registrarSeance(m.jogador.id, alvo.jogador.nomeFicticio);
        });
      bot.sendMessage(
        msg.chat.id,
        "[DEV] Ações de discussão dos bots executadas.",
      );
    } else if (game.fase === "votacao") {
      const alvo = sortear(game.jogadoresVivos);
      fakesVivos.forEach((p) => {
        if (p.jogador.id !== alvo.jogador.id) {
          game.registrarVoto(p.jogador.id, alvo.jogador.nomeFicticio);
        }
      });
      bot.sendMessage(
        msg.chat.id,
        `[DEV] Bots votaram em ${alvo.jogador.nomeFicticio}.`,
      );
    } else if (game.fase === "julgamento") {
      fakesVivos.forEach((p) => {
        if (p.jogador.id !== game.jogadorEmJulgamento?.jogador.id) {
          const veredito = sortear([
            "culpado",
            "culpado",
            "inocente",
            "abster",
          ]);
          game.registrarVotoJulgamento(p.jogador.id, veredito);
        }
      });
      bot.sendMessage(
        msg.chat.id,
        "[DEV] Bots registraram os votos de julgamento.",
      );
    } else if (game.fase === "noite") {
      if (
        game.jesterLinchadoInfo &&
        ehFake(game.jesterLinchadoInfo.jesterId) &&
        game.jesterLinchadoInfo.eleitores.length > 0
      ) {
        const vitima = sortear(game.jesterLinchadoInfo.eleitores);
        game.registrarHaunt(
          game.jesterLinchadoInfo.jesterId,
          vitima.jogador.nomeFicticio,
        );
      }

      if (game.prisioneiro && ehFake(game.prisioneiro.jogador.id)) {
        game.processarMensagemPrivada(
          game.prisioneiro.jogador.id,
          "Sou inocente, me solta!",
        );
      }
      const mafiosoFake = fakesVivos.find(
        (p) =>
          p.papel.alignment.startsWith("Mafia") &&
          game.prisioneiro?.jogador.id !== p.jogador.id,
      );
      if (mafiosoFake) {
        game.processarMensagemPrivada(
          mafiosoFake.jogador.id,
          "Alguém tem um bom alvo para esta noite?",
        );
      }

      fakesVivos.forEach((p) => {
        if (game.prisioneiro?.jogador.id === p.jogador.id) return;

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
          const alvos = game.jogadoresVivos.filter((a) => {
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
          if (alvos.length > 0) {
            game.registrarAcaoNoturna(
              p.jogador.id,
              sortear(alvos).jogador.nomeFicticio,
            );
          }
        }
      });

      if (game.prisioneiro && game.dia >= 2) {
        const jailorFake = fakesVivos.find((p) => p.papel.nome === "Jailor");
        if (jailorFake && Math.random() < 0.3) {
          game.registrarExecucao(jailorFake.jogador.id);
        }
      }

      bot.sendMessage(
        msg.chat.id,
        "[DEV] Ações noturnas dos bots registradas.",
      );
    } else {
      bot.sendMessage(
        msg.chat.id,
        `[DEV] Nada automático configurado para a fase "${game.fase}".`,
      );
    }
  });
}
