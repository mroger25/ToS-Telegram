const {
  PAPEIS_DETALHES,
  LISTA_PAPEIS_CLASSICO,
  TOWN_KILLING_ROLES,
  RANDOM_TOWN_ROLES,
  NEUTRAL_EVIL_ROLES,
  LISTAS_PAPEIS_POR_QTD,
} = require("./papeisClassico.js");
const _ = require("lodash");

function gerarNomesFicticios(jogadores) {
  const nomesFicticios = [
    "Cotton Mather",
    "Deodat Lawson",
    "Edward Bishop",
    "Giles Corey",
    "James Bayley",
    "James Russel",
    "John Hathorne",
    "John Proctor",
    "John Willard",
    "Jonathan Corwin",
    "Samuel Parris",
    "Samuel Sewall",
    "Thomas Danforth",
    "William Hobbs",
    "William Phips",
    "Abigail Hobbs",
    "Alice Young",
    "Ann Hibbins",
    "Ann Putnam",
    "Ann Sears",
    "Betty Parris",
    "Dorothy Good",
    "Lydia Dustin",
    "Martha Corey",
    "Mary Eastey",
    "Mary Johnson",
    "Mary Warren",
    "Sarah Bishop",
    "Sarah Good",
    "Sarah Wildes",
  ];

  const nomesEmbaralhados = _.shuffle(nomesFicticios);

  jogadores.forEach((jogador, i) => {
    jogador.nomeFicticio = nomesEmbaralhados[i];
  });

  return _.shuffle(jogadores);
}

function sortearPapeisModoClassico(numJogadores) {
  const tabela = LISTAS_PAPEIS_POR_QTD[numJogadores] || LISTA_PAPEIS_CLASSICO;
  let roleList = _.cloneDeep(tabela);

  const tkIndex = roleList.indexOf("Town Killing");
  if (tkIndex !== -1) {
    roleList[tkIndex] = _.sample(TOWN_KILLING_ROLES);
  }

  const rtIndex = roleList.indexOf("Random Town");
  if (rtIndex !== -1) {
    roleList[rtIndex] = _.sample(RANDOM_TOWN_ROLES);
  }

  const neIndex = roleList.indexOf("Neutral Evil");
  if (neIndex !== -1) {
    roleList[neIndex] = _.sample(NEUTRAL_EVIL_ROLES);
  }

  return _.shuffle(roleList).slice(0, numJogadores);
}

class Game {
  constructor(id, nome) {
    this.id = id;
    this.nome = nome;
    this.minJogadores = 7;
    this.maxJogadores = 15;
    this.jogadores = [];
    this.estado = "lobby";
    this.observers = [];
    this.lobbyTimer = null;
    this.phaseTimer = null;
    this.fase = null;
    this.dia = 0;
    this.jogadoresVivos = [];
    this.acoesNoturnas = new Map();
    this.votos = new Map();
    this.jogadoresEmJulgamento = null;
    this.votosJulgamento = new Map();
    this.doctorsSelfHealed = new Set();
    this.prisioneiro = null;
    this.jailorExecutions = 3;
    this.jailorDecisao = null;
    this.seanceAlvos = new Map();
    this.mediumQueUsaramSeance = new Set();
    this.veteransOnAlert = new Set();
    this.vigilantesComCulpa = new Set();
    this.jesterLinchadoInfo = null;
    this.vencedoresIndividuais = [];
    this.proximaFaseCallback = null;
  }

  addPlayer(jogador) {
    if (this.estado !== "lobby") return;
    if (this.jogadores.length >= this.maxJogadores) {
      this.notifyObservers("sala_cheia", { jogadorId: jogador.id });
      return;
    }
    if (this.jogadores.some((j) => j.id === jogador.id)) {
      this.notifyObservers("jogador_ja_existe", { jogadorId: jogador.id });
      return;
    }
    this.jogadores.push(jogador);
    this.notifyObservers("jogador_entrou", {
      jogadorId: jogador.id,
      nomeJogador: jogador.nome,
    });
  }

  addObserver(observer) {
    this.observers.push(observer);
  }

  encaminharMensagemChatMortos(remetenteId, texto, remetenteInfo) {
    const nomeRemetente = remetenteInfo.jogador.nomeFicticio;
    const mortos = this.jogadores.filter((j) => j.status === "morto");
    const mediumsVivos = this.jogadoresVivos.filter(
      (j) => j.papel.nome === "Medium",
    );

    // Quem pode ouvir: todos os mortos e os médiuns vivos (que não estejam presos)
    const ouvintes = [...mortos, ...mediumsVivos];
    ouvintes.forEach((ouvinte) => {
      // O remetente não recebe a própria mensagem de volta
      if (ouvinte.jogador.id !== remetenteId) {
        const estaPreso =
          this.prisioneiro &&
          this.prisioneiro.jogador.id === ouvinte.jogador.id;
        // Médium preso ainda ouve, mas não pode falar (essa regra é tratada no processarMensagemPrivada)
        this.notifyObservers("mensagem_chat_mortos", {
          destinatarioId: ouvinte.jogador.id,
          nomeRemetente,
          texto,
        });
      }
    });
  }

  encaminharMensagemPrisao(remetenteId, texto) {
    if (!this.prisioneiro) return;

    const jailor = this.jogadores.find((j) => j.papel.nome === "Jailor");
    const eJailor = remetenteId === jailor.jogador.id;
    const ePrisioneiro = remetenteId === this.prisioneiro.jogador.id;

    if (this.fase === "noite" && (eJailor || ePrisioneiro)) {
      const destinatarioId = eJailor
        ? this.prisioneiro.jogador.id
        : jailor.jogador.id;
      const nomeRemetente = eJailor ? "Jailor" : "Prisioneiro";
      this.notifyObservers("mensagem_prisao", {
        destinatarioId,
        nomeRemetente,
        texto,
      });
    }
  }

  encaminharMensagemSeance(remetenteId, texto, remetenteInfo) {
    const alvoId = this.seanceAlvos.get(remetenteId) || remetenteId;
    const mediumsNestaSeance = Array.from(this.seanceAlvos.entries())
      .filter(([mid, tid]) => tid === alvoId)
      .map(([mid, tid]) => mid);

    const alvo = this.jogadores.find((j) => j.jogador.id === alvoId);

    // Se o remetente é o alvo da séance
    if (remetenteId === alvoId) {
      // A mensagem vai para todos os médiuns que estão fazendo séance com ele
      mediumsNestaSeance.forEach((mediumId) => {
        this.notifyObservers("mensagem_seance", {
          destinatarioId: mediumId,
          nomeRemetente: alvo.jogador.nomeFicticio,
          texto,
        });
      });
    } else {
      // Se o remetente é um dos médiuns
      // A mensagem vai para o alvo
      this.notifyObservers("mensagem_seance", {
        destinatarioId: alvoId,
        nomeRemetente: "Medium",
        texto,
      });
      // E para outros médiuns na mesma séance
      mediumsNestaSeance.forEach((outroMediumId) => {
        if (outroMediumId !== remetenteId) {
          this.notifyObservers("mensagem_seance", {
            destinatarioId: outroMediumId,
            nomeRemetente: "Medium",
            texto,
          });
        }
      });
    }
  }

  encaminharMensagemMafia(remetenteId, texto, remetenteInfo) {
    const membrosMafia = this.jogadoresVivos.filter(
      (j) =>
        j.papel.alignment.startsWith("Mafia") &&
        j.jogador.id !== remetenteId &&
        (!this.prisioneiro || this.prisioneiro.jogador.id !== j.jogador.id),
    );

    membrosMafia.forEach((membro) => {
      this.notifyObservers("mensagem_mafia", {
        destinatarioId: membro.jogador.id,
        nomeRemetente: `${remetenteInfo.jogador.nomeFicticio} (${remetenteInfo.papel.nome})`,
        texto,
      });
    });
  }

  verificarPromocaoMafia() {
    const gfExistiu = this.jogadores.some((j) => j.papel.nome === "Godfather");
    if (!gfExistiu) return;
    const mafiaViva = this.jogadoresVivos.filter((j) =>
      j.papel.alignment.startsWith("Mafia"),
    );
    if (mafiaViva.length === 0) return;

    const temGF = mafiaViva.some((j) => j.papel.nome === "Godfather");
    const mafioso = mafiaViva.find((j) => j.papel.nome === "Mafioso");
    const framer = mafiaViva.find((j) => j.papel.nome === "Framer");

    if (!temGF && mafioso) {
      mafioso.papel = { nome: "Godfather", ...PAPEIS_DETALHES["Godfather"] };
      this.notifyObservers("mafia_promovida", {
        jogadorId: mafioso.jogador.id,
        novoPapel: "Godfather",
      });
    } else if (!temGF && !mafioso && framer) {
      framer.papel = { nome: "Mafioso", ...PAPEIS_DETALHES["Mafioso"] };
      this.notifyObservers("mafia_promovida", {
        jogadorId: framer.jogador.id,
        novoPapel: "Mafioso",
      });
    }
  }

  executarLinchamento() {
    const jogadorMorto = this.jogadorEmJulgamento;
    const eleitoresCulpados = [];

    if (
      jogadorMorto.papel.nome === "Jailor" ||
      (this.prisioneiro &&
        this.prisioneiro.jogador.id === jogadorMorto.jogador.id)
    ) {
      this.prisioneiro = null;
      this.jailorDecisao = null;
    }

    // Lógica de vitória do Jester
    if (jogadorMorto.papel.nome === "Jester") {
      this.vencedoresIndividuais.push(
        `${jogadorMorto.jogador.nomeFicticio} (Jester)`,
      );
      for (const [votadorId, veredito] of this.votosJulgamento.entries()) {
        // Adiciona quem votou 'culpado' ou se absteve
        if (veredito !== "inocente") {
          const eleitor = this.jogadoresVivos.find(
            (j) => j.jogador.id === votadorId,
          );
          if (eleitor) {
            eleitoresCulpados.push(eleitor);
          }
        }
      }

      this.jesterLinchadoInfo = {
        jesterId: jogadorMorto.jogador.id,
        eleitores: eleitoresCulpados,
      };

      this.notifyObservers("jester_linchado", this.jesterLinchadoInfo);
    }

    // Logo após a lógica do Jester em executarLinchamento():
    if (eleitoresCulpados.length > 0) {
      this.jesterLinchadoInfo = {
        jesterId: jogadorMorto.jogador.id,
        eleitores: eleitoresCulpados,
      };
      this.notifyObservers("jester_linchado", this.jesterLinchadoInfo);
    }

    // Lógica de vitória do Executioner
    const executionerVencedor = this.jogadoresVivos.find(
      (j) =>
        j.papel.nome === "Executioner" &&
        j.alvoExecutioner === jogadorMorto.jogador.nomeFicticio,
    );
    if (executionerVencedor) {
      this.vencedoresIndividuais.push(
        `${executionerVencedor.jogador.nomeFicticio} (Executioner)`,
      );
      this.notifyObservers("executioner_venceu", {
        executioner: executionerVencedor,
      });
    }

    // Atualiza status e lista de vivos
    jogadorMorto.status = "morto";
    this.jogadoresVivos = this.jogadoresVivos.filter(
      (j) => j.jogador.id !== jogadorMorto.jogador.id,
    );

    this.verificarPromocaoMafia();
    this.notifyObservers("jogador_linchado", { jogadorMorto });

    // Remove o jogador da lista de vivos
    jogadorMorto.status = "morto";
    this.jogadoresVivos = this.jogadoresVivos.filter(
      (j) => j.jogador.id !== jogadorMorto.jogador.id,
    );

    if (this.verificarFimDeJogo()) return;

    this.iniciarNoite();
  }

  iniciarDia() {
    this.dia++;
    this.fase = "discussao";

    const eventosDaNoite =
      this.dia > 1
        ? this.processarAcoesNoturnas()
        : { mortes: [], resultadosPrivados: [] };

    if (this.verificarFimDeJogo(eventosDaNoite.mortes)) return;

    this.notifyObservers("dia_iniciou", {
      dia: this.dia,
      jogadoresVivos: this.jogadoresVivos,
      mortes: eventosDaNoite.mortes,
      resultadosPrivados: eventosDaNoite.resultadosPrivados,
    });

    if (this.dia === 1) {
      this.agendarProximaFase(() => this.iniciarNoite(), 30000);
    } else {
      this.agendarProximaFase(() => this.iniciarVotacao(), 120000);
    }
  }

  iniciarDefesa() {
    this.fase = "defesa";
    this.notifyObservers("defesa_iniciou", {
      acusado: this.jogadorEmJulgamento,
    });

    // 30 segundos para defesa
    this.agendarProximaFase(() => this.iniciarJulgamento(), 30000);
  }

  iniciarJulgamento() {
    this.fase = "julgamento";
    this.votosJulgamento.clear();
    this.notifyObservers("julgamento_iniciou", {
      acusado: this.jogadorEmJulgamento,
    });

    // 30 segundos para votar
    this.agendarProximaFase(() => this.processarJulgamento(), 30000);
  }

  iniciarNoite() {
    this.fase = "noite";
    this.acoesNoturnas.clear();

    this.seanceAlvos.forEach((alvoId, mediumId) => {
      this.notifyObservers("seance_iniciada", { alvoId });
      this.mediumQueUsaramSeance.add(mediumId);
    });

    this.notifyObservers("noite_iniciou", {
      dia: this.dia,
      jogadoresVivos: this.jogadoresVivos,
    });
    this.agendarProximaFase(() => this.iniciarDia(), 60000);
  }

  iniciarPrisao(jailorId) {
    if (this.fase !== "discussao") return;
    const jailor = this.jogadoresVivos.find(
      (j) => j.jogador.id === jailorId && j.papel.nome === "Jailor",
    );
    if (jailor) {
      const alvos = this.jogadoresVivos.filter(
        (j) => j.jogador.id !== jailorId,
      );
      this.notifyObservers("exibir_alvos_prisao", { jailorId, alvos });
    }
  }

  iniciarSeance(mediumId) {
    if (this.fase === "noite") {
      this.notifyObservers("erro_acao", {
        jogadorId: mediumId,
        motivo: "Você só pode escolher um alvo durante o dia.",
      });
      return;
    }
    const medium = this.jogadores.find(
      (j) => j.jogador.id === mediumId && j.papel.nome === "Medium",
    );
    if (!medium || medium.status !== "morto") {
      this.notifyObservers("erro_acao", {
        jogadorId: mediumId,
        motivo: "Apenas um Medium morto pode usar /seance.",
      });
      return;
    }
    if (this.mediumQueUsaramSeance.has(mediumId)) {
      this.notifyObservers("erro_acao", {
        jogadorId: mediumId,
        motivo: "Você já usou sua sessão espiritual.",
      });
      return;
    }
    this.notifyObservers("exibir_alvos_seance", {
      mediumId,
      alvos: this.jogadoresVivos,
    });
  }

  iniciarUltimasPalavras() {
    this.fase = "ultimas_palavras";
    this.notifyObservers("ultimas_palavras_iniciou", {
      acusado: this.jogadorEmJulgamento,
    });

    // 15 segundos para últimas palavras
    this.agendarProximaFase(() => this.executarLinchamento(), 15000);
  }

  iniciarVotacao() {
    this.fase = "votacao";
    this.votos.clear();
    this.notifyObservers("votacao_iniciou", {
      jogadoresVivos: this.jogadoresVivos,
    });
    this.agendarProximaFase(() => this.processarVotos(), 60000);
  }

  notifyObservers(evento, dados) {
    this.observers.forEach((observer) => observer.update(evento, dados, this));
  }

  processarAcoesNoturnas() {
    let mortes = [];
    let resultadosPrivados = [];
    let curas = new Map();
    let bloqueios = new Set();
    let frames = new Set();
    let visitasNoturnas = new Map();
    const NIVEIS = {
      None: 0,
      Basic: 1,
      Powerful: 2,
      Unstoppable: 3,
    };

    const estaPreso = (id) =>
      this.prisioneiro && this.prisioneiro.jogador.id === id;

    const estaBloqueado = (jogadorInfo) =>
      estaPreso(jogadorInfo.jogador.id) ||
      (bloqueios.has(jogadorInfo.jogador.id) &&
        !jogadorInfo.papel.immunities?.includes("Role block Immunity"));

    const resolverAtaque = (atacante, alvo, nivelAtaqueNome) => {
      const nivelAtaque = NIVEIS[nivelAtaqueNome] || 0;

      // 1. Verifica se o alvo está preso (ataques externos não atingem quem está na prisão)
      const isAlvoPreso =
        this.prisioneiro && this.prisioneiro.jogador.id === alvo.jogador.id;
      if (isAlvoPreso && nivelAtaque < NIVEIS.Unstoppable) {
        if (atacante) {
          resultadosPrivados.push({
            jogadorId: atacante.jogador.id,
            mensagem: "Seu alvo estava na prisão e não pôde ser atacado.",
          });
        }
        resultadosPrivados.push({
          jogadorId: alvo.jogador.id,
          mensagem: "Alguém tentou te atacar enquanto você estava na prisão.",
        });
        return false;
      }

      // 2. Calcula a defesa efetiva do alvo
      const defesaBase = NIVEIS[alvo.papel.defense] || 0;
      const temCura =
        curas.has(alvo.jogador.id) && curas.get(alvo.jogador.id) !== "alert";
      const estaEmAlerta = this.veteransOnAlert.has(alvo.jogador.id);

      let defesaEfetiva = defesaBase;
      if (estaEmAlerta) defesaEfetiva = Math.max(defesaEfetiva, NIVEIS.Basic);
      if (temCura) defesaEfetiva = Math.max(defesaEfetiva, NIVEIS.Powerful);

      // 3. Compara ataque vs defesa
      if (nivelAtaque > defesaEfetiva) {
        mortes.push(alvo.jogador.nomeFicticio);
        return true;
      }

      // 4. Alvo sobreviveu: envia os avisos adequados
      if (temCura && nivelAtaque > defesaBase) {
        const doctorId = curas.get(alvo.jogador.id);
        resultadosPrivados.push({
          jogadorId: doctorId,
          mensagem:
            "Seu alvo foi atacado, mas você chegou a tempo de salvá-lo!",
        });
        resultadosPrivados.push({
          jogadorId: alvo.jogador.id,
          mensagem: "Você foi atacado na noite passada, mas alguém te curou!",
        });
      } else {
        if (atacante) {
          resultadosPrivados.push({
            jogadorId: atacante.jogador.id,
            mensagem: "A defesa do seu alvo era muito alta para matá-lo!",
          });
        }
        resultadosPrivados.push({
          jogadorId: alvo.jogador.id,
          mensagem:
            "Alguém tentou te atacar na noite passada, mas sua defesa era muito alta!",
        });
      }

      return false;
    };

    if (this.jesterLinchadoInfo) {
      const alvoId =
        this.jesterLinchadoInfo.alvoId ||
        _.sample(this.jesterLinchadoInfo.eleitores)?.jogador.id;

      const alvo = this.jogadores.find((j) => j.jogador.id === alvoId);
      if (alvo && alvo.status === "vivo") {
        mortes.push(alvo.jogador.nomeFicticio);
        alvo.causaDaMorte = "assombrado por um Jester vingativo";
      }
      // A assombração só ocorre uma vez
      this.jesterLinchadoInfo = null;
    }

    // Lógica de suicídio do Vigilante
    const vigilantesSuicidas = new Set(this.vigilantesComCulpa);
    vigilantesSuicidas.forEach((vigilanteId) => {
      const vigilante = this.jogadores.find(
        (j) => j.jogador.id === vigilanteId,
      );
      if (vigilante && vigilante.status === "vivo") {
        mortes.push(vigilante.jogador.nomeFicticio);
        resultadosPrivados.push({
          jogadorId: vigilanteId,
          mensagem: "Você sucumbiu à culpa por ter matado um inocente.",
        });
      }
    });
    this.vigilantesComCulpa.clear();

    const registrarVisita = (visitante, visitado) => {
      if (!visitado) return;
      if (!visitasNoturnas.has(visitado.jogador.id)) {
        visitasNoturnas.set(visitado.jogador.id, []);
      }
      visitasNoturnas
        .get(visitado.jogador.id)
        .push(visitante.jogador.nomeFicticio);
    };

    if (this.prisioneiro) {
      bloqueios.add(this.prisioneiro.jogador.id);
    }

    if (this.prisioneiro && this.jailorDecisao === "executar") {
      this.jailorExecutions--;
      mortes.push(this.prisioneiro.jogador.nomeFicticio);

      if (this.prisioneiro.papel.alignment.startsWith("Town")) {
        this.jailorExecutions = 0;
        const jailor = this.jogadores.find((j) => j.papel.nome === "Jailor");
        if (jailor) {
          resultadosPrivados.push({
            jogadorId: jailor.jogador.id,
            mensagem:
              "Você executou um membro da cidade e " +
              "perdeu suas execuções restantes.",
          });
        }
      }
    }

    const acoesOrdenadas = Array.from(this.acoesNoturnas.values()).sort(
      (a, b) => (a.ator.papel.priority || 99) - (b.ator.papel.priority || 99),
    );

    this.veteransOnAlert.forEach((veteranId) => {
      if (estaPreso(veteranId)) {
        this.veteransOnAlert.delete(veteranId);
        return;
      }
      bloqueios.delete(veteranId);
      curas.set(veteranId, "alert");
    });

    // Primeira passagem
    acoesOrdenadas.forEach(({ ator, alvo }) => {
      if (estaBloqueado(ator)) return;
      if (
        ator.papel.nome === "Vigilante" &&
        vigilantesSuicidas.has(ator.jogador.id)
      ) {
        return;
      }

      const mafiosoVivo = this.jogadoresVivos.find(
        (j) => j.papel.nome === "Mafioso",
      );
      const mafiosoLivre =
        mafiosoVivo && !bloqueios.has(mafiosoVivo.jogador.id);

      if (ator.papel.nome === "Godfather" && mafiosoLivre) {
        // O Godfather não sai de casa; quem visita o alvo escolhido por ele é o Mafioso
        if (!bloqueios.has(ator.jogador.id)) {
          registrarVisita(mafiosoVivo, alvo);
        }
      } else if (ator.papel.nome === "Mafioso") {
        // Só registra a visita própria do Mafioso se o Godfather não tiver dado uma ordem
        const gfVivo = this.jogadoresVivos.find(
          (j) => j.papel.nome === "Godfather",
        );
        const gfDeuOrdem =
          gfVivo &&
          !bloqueios.has(gfVivo.jogador.id) &&
          this.acoesNoturnas.has(gfVivo.jogador.id);

        if (!bloqueios.has(ator.jogador.id) && !gfDeuOrdem) {
          registrarVisita(ator, alvo);
        }
      } else {
        registrarVisita(ator, alvo);
      }

      switch (ator.papel.nome) {
        case "Tavern Keeper":
          bloqueios.add(alvo.jogador.id);
          break;
        case "Doctor":
          const isMayorRevealed =
            alvo.papel.nome === "Mayor" && alvo.isMayorRevealed;
          if (isMayorRevealed) {
            resultadosPrivados.push({
              jogadorId: ator.jogador.id,
              mensagem: "Você não pode curar um Mayor que já se revelou.",
            });
            return;
          }
          if (ator.jogador.id === alvo.jogador.id) {
            if (this.doctorsSelfHealed.has(ator.jogador.id)) {
              resultadosPrivados.push({
                jogadorId: ator.jogador.id,
                mensagem: "Você não pode se curar mais de uma vez.",
              });
              return;
            }
            this.doctorsSelfHealed.add(ator.jogador.id);
          }
          curas.set(alvo.jogador.id, ator.jogador.id);
          break;
        case "Framer":
          frames.add(alvo.jogador.id);
          break;
      }
    });

    // Avisa jogadores bloqueados pela Tavern Keeper (exceto presos, imunes e Veteran em alerta)
    bloqueios.forEach((bloqueadoId) => {
      if (estaPreso(bloqueadoId)) return;
      if (this.veteransOnAlert.has(bloqueadoId)) return;

      const alvoBloqueado = this.jogadores.find(
        (j) => j.jogador.id === bloqueadoId,
      );
      if (
        alvoBloqueado &&
        !alvoBloqueado.papel.immunities?.includes("Role block Immunity")
      ) {
        resultadosPrivados.push({
          jogadorId: bloqueadoId,
          mensagem:
            "Você foi bloqueado(a) na noite passada e não pôde usar sua habilidade!",
        });
      }
    });

    const acoesDoTavernKeeper = acoesOrdenadas.filter(
      (a) =>
        a.ator.papel.nome === "Tavern Keeper" && !estaPreso(a.ator.jogador.id),
    );
    acoesDoTavernKeeper.forEach(({ ator, alvo }) => {
      const isSKPreso =
        this.prisioneiro && this.prisioneiro.jogador.id === alvo.jogador.id;
      if (alvo.papel.nome === "Serial Killer" && !isSKPreso) {
        if (!curas.has(ator.jogador.id)) {
          mortes.push(ator.jogador.nomeFicticio);
        }
        resultadosPrivados.push({
          jogadorId: ator.jogador.id,
          mensagem: "Você foi atacado pelo Serial Killer que você visitou!",
        });
        if (curas.has(ator.jogador.id)) {
          const doctorId = curas.get(ator.jogador.id);
          resultadosPrivados.push({
            jogadorId: doctorId,
            mensagem: `Seu alvo foi atacado, mas você o salvou!`,
          });
        }
      }
    });

    this.veteransOnAlert.forEach((veteranId) => {
      const veteran = this.jogadores.find((j) => j.jogador.id === veteranId);
      const visitantes = visitasNoturnas.get(veteranId) || [];

      visitantes.forEach((nomeVisitante) => {
        const visitante = this.jogadores.find(
          (j) => j.jogador.nomeFicticio === nomeVisitante,
        );
        if (visitante) {
          resolverAtaque(veteran, visitante, "Powerful");
          resultadosPrivados.push({
            jogadorId: veteranId,
            mensagem: `Você atirou em alguém que te visitou!`,
          });
        }
      });
    });

    // Segunda passagem
    acoesOrdenadas.forEach(({ ator, alvo }) => {
      if (estaBloqueado(ator)) return;
      const isFramed = frames.has(alvo.jogador.id);
      switch (ator.papel.nome) {
        case "Sheriff":
          const checkResult = ator.papel.checkSuspicious(alvo.papel);
          let finalResult = checkResult;
          if (isFramed) {
            finalResult = "suspeito";
          }
          let mensagemSheriff = "";
          if (finalResult === "suspeito") {
            mensagemSheriff = `Seu alvo é suspeito ou foi incriminado!`;
          } else {
            mensagemSheriff = `Você não conseguiu encontrar evidências de irregularidades. Seu alvo é inocente ou sabe esconder segredos!`;
          }
          resultadosPrivados.push({
            jogadorId: ator.jogador.id,
            mensagem:
              `Resultado da interrogação em *${alvo.jogador.nomeFicticio}*:\n` +
              `${mensagemSheriff}`,
          });
          break;
        case "Investigator":
          let resultadoInvestigator;
          if (isFramed) {
            resultadoInvestigator =
              "Seu alvo pode ser um: Framer, Vampire, or Jester.";
          } else {
            resultadoInvestigator = ator.papel.getResult(alvo.papel.nome);
          }
          resultadosPrivados.push({
            jogadorId: ator.jogador.id,
            mensagem:
              `Resultado da investigação em *${alvo.jogador.nomeFicticio}*:\n` +
              `${resultadoInvestigator}`,
          });
          break;
        case "Lookout":
          const visitantes = (
            visitasNoturnas.get(alvo.jogador.id) || []
          ).filter((nome) => nome !== ator.jogador.nomeFicticio);
          let mensagemLookout;
          if (visitantes.length > 0) {
            mensagemLookout =
              `Alguém visitou seu alvo (*${alvo.jogador.nomeFicticio}*) na noite passada!\n\n` +
              `Visitantes:\n${visitantes.join(`\n`)}`;
          } else {
            mensagemLookout = `Ninguém visitou seu alvo (*${alvo.jogador.nomeFicticio}*) na noite passada.`;
          }
          resultadosPrivados.push({
            jogadorId: ator.jogador.id,
            mensagem: mensagemLookout,
          });
          break;
        case "Vigilante":
          if (
            ator.papel.nome === "Vigilante" &&
            vigilantesSuicidas.has(ator.jogador.id)
          ) {
            return;
          }

          const alvoEstaPreso =
            this.prisioneiro?.jogador.id === alvo.jogador.id;
          if (!alvoEstaPreso) {
            ator.bulletsRemaining--;
          }
          const matou = resolverAtaque(ator, alvo, "Basic");
          if (matou && alvo.papel.alignment.startsWith("Town")) {
            this.vigilantesComCulpa.add(ator.jogador.id);
          }
          break;
        case "Serial Killer":
          const tavernKeeperQueBloqueou = acoesDoTavernKeeper.find(
            (a) => a.alvo.jogador.id === ator.jogador.id,
          );
          if (
            ator.papel.nome === "Serial Killer" &&
            tavernKeeperQueBloqueou
            // && alvo.jogador.id === tavernKeeperQueBloqueou.ator.jogador.id // esta condição permite o sk matar o alvo escolhido e o Tavern Keeper na mesma noite
          ) {
            return;
          }
          resolverAtaque(ator, alvo, "Basic");
          break;
      }
    });

    // Coordenação do ataque da Máfia (apenas 1 morte por noite)
    const acaoGF = acoesOrdenadas.find(
      (a) => a.ator.papel.nome === "Godfather",
    );
    const acaoMafioso = acoesOrdenadas.find(
      (a) => a.ator.papel.nome === "Mafioso",
    );

    const gfDisponivel = acaoGF && !bloqueios.has(acaoGF.ator.jogador.id);
    const mafiosoDisponivel =
      acaoMafioso && !bloqueios.has(acaoMafioso.ator.jogador.id);

    // Define quem é o alvo (Godfather tem prioridade sobre o Mafioso)
    const alvoMafia =
      (gfDisponivel && acaoGF.alvo) || (mafiosoDisponivel && acaoMafioso.alvo);

    if (alvoMafia) {
      // Quem faz a visita/ataque: Mafioso se estiver vivo e livre; senão, o Godfather
      const mafiosoVivo = this.jogadoresVivos.find(
        (j) => j.papel.nome === "Mafioso",
      );
      const mafiosoLivre =
        mafiosoVivo && !bloqueios.has(mafiosoVivo.jogador.id);

      const executor = mafiosoLivre ? mafiosoVivo : acaoGF?.ator;

      if (executor) {
        resolverAtaque(executor, alvoMafia, "Basic");
      }
    }

    const mortesUnicas = [...new Set(mortes)];
    mortesUnicas.forEach((nomeMorto) => {
      const jogadorMorto = this.jogadores.find(
        (j) => j.jogador.nomeFicticio === nomeMorto,
      );
      if (jogadorMorto) jogadorMorto.status = "morto";
    });

    this.jogadoresVivos = this.jogadores.filter((j) => j.status === "vivo");

    // Se o alvo do Executioner morreu à noite, ele vira Jester
    this.jogadoresVivos.forEach((j) => {
      if (
        j.papel.nome === "Executioner" &&
        j.alvoExecutioner &&
        mortesUnicas.includes(j.alvoExecutioner)
      ) {
        j.papel = { nome: "Jester", ...PAPEIS_DETALHES["Jester"] };
        j.alvoExecutioner = null;
        this.notifyObservers("executioner_virou_jester", {
          jogadorId: j.jogador.id,
        });
      }
    });

    this.verificarPromocaoMafia();

    this.prisioneiro = null;
    this.jailorDecisao = null;
    this.veteransOnAlert.clear();
    this.seanceAlvos.clear();

    return { mortes: mortesUnicas, resultadosPrivados };
  }

  processarJulgamento() {
    let votosCulpado = 0;
    let votosInocente = 0;

    for (const [votadorId, veredito] of this.votosJulgamento.entries()) {
      const votador = this.jogadores.find((j) => j.jogador.id === votadorId);
      const pesoVoto =
        votador && votador.papel.nome === "Mayor" && votador.isMayorRevealed
          ? 3
          : 1;
      if (veredito === "culpado") votosCulpado += pesoVoto;
      if (veredito === "inocente") votosInocente += pesoVoto;
    }

    const resultado = {
      culpado: votosCulpado,
      inocente: votosInocente,
      votos: this.votosJulgamento,
      jogadores: this.jogadores,
    };

    this.notifyObservers("julgamento_finalizado", resultado);

    if (votosCulpado > votosInocente) {
      this.iniciarUltimasPalavras();
    } else {
      this.notifyObservers("jogador_inocentado", {
        jogador: this.jogadorEmJulgamento,
      });
      this.iniciarNoite();
    }
  }

  processarMensagemPrivada(remetenteId, texto) {
    if (this.estado !== "em_jogo") return;
    const jogador = this.jogadores.find((j) => j.jogador.id === remetenteId);
    if (!jogador) return;

    // Se for o Jailor ou o Prisioneiro, usa o chat da prisão
    const jailorVivo = this.jogadoresVivos.some(
      (j) => j.papel.nome === "Jailor",
    );
    if (
      this.fase === "noite" &&
      this.prisioneiro &&
      jailorVivo &&
      (remetenteId === this.prisioneiro.jogador.id ||
        (jogador.papel.nome === "Jailor" && jogador.status === "vivo"))
    ) {
      this.encaminharMensagemPrisao(remetenteId, texto);
      return;
    }

    // Chat noturno da Máfia
    if (
      this.fase === "noite" &&
      jogador.status === "vivo" &&
      jogador.papel.alignment.startsWith("Mafia")
    ) {
      this.encaminharMensagemMafia(remetenteId, texto, jogador);
      return;
    }

    // Se estiver em séance (seja como Medium ou alvo)
    const estaEmSeance =
      Array.from(this.seanceAlvos.values()).includes(remetenteId) ||
      this.seanceAlvos.has(remetenteId);
    if (this.fase === "noite" && estaEmSeance) {
      this.encaminharMensagemSeance(remetenteId, texto, jogador);
      return;
    }

    // Se for um Medium vivo falando com os mortos
    if (
      this.fase === "noite" &&
      jogador.papel.nome === "Medium" &&
      jogador.status === "vivo"
    ) {
      this.encaminharMensagemChatMortos(remetenteId, texto, jogador);
      return;
    }

    // Chat público diurno (jogadores vivos falando anonimamente pelo PV)
    if (jogador.status === "vivo" && this.fase !== "noite") {
      const fasesLivres = ["discussao", "votacao", "julgamento"];
      const fasesRestritas = ["defesa", "ultimas_palavras"];
      const ehAcusado = this.jogadorEmJulgamento?.jogador.id === remetenteId;

      if (
        fasesLivres.includes(this.fase) ||
        (fasesRestritas.includes(this.fase) && ehAcusado)
      ) {
        const textoLimpo = texto.trim().slice(0, 300);
        if (!textoLimpo) return;

        this.notifyObservers("mensagem_chat_dia", {
          nomeRemetente: jogador.jogador.nomeFicticio,
          texto: textoLimpo,
          destaque: fasesRestritas.includes(this.fase),
        });
      } else {
        this.notifyObservers("erro_acao", {
          jogadorId: remetenteId,
          motivo: "Silêncio! Apenas o(a) acusado(a) pode falar agora.",
        });
      }
      return;
    }

    // Aviso se um jogador vivo sem canal noturno digitar durante a noite
    if (jogador.status === "vivo" && this.fase === "noite") {
      this.notifyObservers("erro_acao", {
        jogadorId: remetenteId,
        motivo: "É noite — suas mensagens não são enviadas para a cidade.",
      });
      return;
    }

    // Se for um jogador morto falando
    if (jogador.status === "morto") {
      this.encaminharMensagemChatMortos(remetenteId, texto, jogador);
      return;
    }
  }

  processarVotos() {
    if (this.votos.size === 0) {
      this.notifyObservers("votacao_sem_votos", {});
      this.iniciarNoite();
      return;
    }

    const contagem = new Map();
    for (const [votadorId, alvoId] of this.votos.entries()) {
      const votador = this.jogadores.find((j) => j.jogador.id === votadorId);
      const pesoVoto =
        votador && votador.papel.nome === "Mayor" && votador.isMayorRevealed
          ? 3
          : 1;
      contagem.set(alvoId, (contagem.get(alvoId) || 0) + pesoVoto);
    }

    let maisVotadoId = null;
    let maxVotos = 0;
    for (const [jogadorId, numVotos] of contagem.entries()) {
      if (numVotos > maxVotos) {
        maxVotos = numVotos;
        maisVotadoId = jogadorId;
      }
    }

    // Verificar se houve empate
    const empates = Array.from(contagem.values()).filter(
      (v) => v === maxVotos,
    ).length;

    if (
      empates > 1 ||
      maxVotos < Math.floor(this.jogadoresVivos.length / 2) + 1
    ) {
      // Precisa de maioria simples
      this.notifyObservers("votacao_sem_julgamento", {});
      this.iniciarNoite();
      return;
    }

    this.jogadorEmJulgamento = this.jogadoresVivos.find(
      (j) => j.jogador.id === maisVotadoId,
    );
    this.iniciarDefesa();
  }

  registrarAcaoNoturna(atorId, alvoNomeFicticio) {
    if (this.prisioneiro && this.prisioneiro.jogador.id === atorId) return;
    if (this.fase !== "noite") return;
    const ator = this.jogadoresVivos.find((j) => j.jogador.id === atorId);
    const alvo = this.jogadoresVivos.find(
      (j) => j.jogador.nomeFicticio === alvoNomeFicticio,
    );
    if (ator && alvo) {
      this.acoesNoturnas.set(atorId, { ator, alvo });
      this.notifyObservers("acao_registrada", {
        jogadorId: atorId,
        nomeAlvo: alvo.jogador.nomeFicticio,
      });
    }
  }

  registrarAlerta(veteranId) {
    if (this.prisioneiro && this.prisioneiro.jogador.id === veteranId) return;
    if (this.fase !== "noite") return;
    const veteran = this.jogadoresVivos.find(
      (j) => j.jogador.id === veteranId && j.papel.nome === "Veteran",
    );
    if (veteran && veteran.alertsRemaining > 0) {
      this.veteransOnAlert.add(veteran.jogador.id);
      veteran.alertsRemaining--;
      this.notifyObservers("alerta_ativado", {
        veteranId,
        remaining: veteran.alertsRemaining,
      });
    }
  }

  registrarExecucao(jailorId) {
    if (this.fase !== "noite") {
      this.notifyObservers("erro_acao", {
        jogadorId: jailorId,
        motivo: "Você só pode executar o prisioneiro durante a noite.",
      });
      return false;
    }
    if (this.dia < 2) {
      this.notifyObservers("erro_acao", {
        jogadorId: jailorId,
        motivo:
          "Você não pode executar ninguém na Noite 1. As execuções liberam a partir da Noite 2.",
      });
      return false;
    }
    if (!this.prisioneiro) {
      this.notifyObservers("erro_acao", {
        jogadorId: jailorId,
        motivo: "Você não prendeu ninguém para esta noite.",
      });
      return false;
    }

    const jailor = this.jogadores.find(
      (j) => j.jogador.id === jailorId && j.papel.nome === "Jailor",
    );
    if (!jailor || jailor.status !== "vivo") {
      this.notifyObservers("erro_acao", {
        jogadorId: jailorId,
        motivo: "Apenas o Jailor vivo pode executar.",
      });
      return false;
    }
    if (this.jailorExecutions <= 0) {
      this.notifyObservers("erro_acao", {
        jogadorId: jailorId,
        motivo: "Você não tem mais execuções restantes.",
      });
      return false;
    }

    this.jailorDecisao = "executar";
    this.notifyObservers("execucao_registrada", { jailorId });
    return true;
  }

  registrarHaunt(jesterId, alvoNomeFicticio) {
    if (
      this.jesterLinchadoInfo &&
      this.jesterLinchadoInfo.jesterId === jesterId
    ) {
      const alvo = this.jesterLinchadoInfo.eleitores.find(
        (j) => j.jogador.nomeFicticio === alvoNomeFicticio,
      );
      if (alvo) {
        this.jesterLinchadoInfo.alvoId = alvo.jogador.id;
        this.notifyObservers("haunt_registrado", {
          jesterId,
          alvoNome: alvo.jogador.nomeFicticio,
        });
      }
    }
  }

  registrarPrisao(jailorId, alvoNomeFicticio) {
    if (this.fase !== "discussao") return;
    const jailor = this.jogadoresVivos.find(
      (j) => j.jogador.id === jailorId && j.papel.nome === "Jailor",
    );
    const alvo = this.jogadoresVivos.find(
      (j) => j.jogador.nomeFicticio === alvoNomeFicticio,
    );
    if (jailor && alvo) {
      this.prisioneiro = alvo;
      this.notifyObservers("prisao_sucesso", {
        jailor: jailor,
        prisioneiro: this.prisioneiro,
      });
    } else {
      this.notifyObservers("prisao_falhou", { jogadorId: jailorId });
    }
  }

  registrarSeance(mediumId, alvoNomeFicticio) {
    if (this.fase !== "discussao" && this.fase !== "votacao") return;

    const medium = this.jogadores.find((j) => j.jogador.id === mediumId);
    const alvo = this.jogadoresVivos.find(
      (j) => j.jogador.nomeFicticio === alvoNomeFicticio,
    );

    if (medium && alvo && !this.mediumQueUsaramSeance.has(mediumId)) {
      this.seanceAlvos.set(mediumId, alvo.jogador.id);
      this.notifyObservers("seance_registrada", {
        mediumId,
        alvoNome: alvo.jogador.nomeFicticio,
      });
    }
  }

  registrarVoto(votadorId, alvoNomeFicticio) {
    if (this.fase !== "votacao") return;

    const votador = this.jogadoresVivos.find((j) => j.jogador.id === votadorId);
    const alvo = this.jogadoresVivos.find(
      (j) => j.jogador.nomeFicticio === alvoNomeFicticio,
    );

    if (votador && alvo && votador.jogador.id === alvo.jogador.id) {
      this.notifyObservers("erro_votacao", {
        jogadorId: votadorId,
        motivo: "Você não pode votar em si mesmo.",
      });
      return;
    }

    if (votador && alvo) {
      this.votos.set(votadorId, alvo.jogador.id);
      this.notifyObservers("voto_registrado", {
        votador: votador.jogador.nomeFicticio,
        alvo: alvo.jogador.nomeFicticio,
      });
    }
  }

  registrarVotoJulgamento(votadorId, veredito) {
    if (this.fase !== "julgamento") return;
    const votadorVivo = this.jogadoresVivos.find(
      (j) => j.jogador.id === votadorId,
    );
    if (!votadorVivo) return;
    if (votadorId === this.jogadorEmJulgamento.jogador.id) return;
    this.votosJulgamento.set(votadorId, veredito);
    const votador = this.jogadores.find((j) => j.jogador.id === votadorId);
    this.notifyObservers("voto_julgamento_registrado", {
      votador: votador.jogador.nomeFicticio,
    });
  }

  revealMayor(playerId) {
    if (this.fase !== "discussao" && this.fase !== "votacao") {
      this.notifyObservers("erro_acao", {
        jogadorId: playerId,
        motivo: "Você só pode se revelar durante o dia (discussão ou votação).",
      });
      return false;
    }
    const mayor = this.jogadoresVivos.find(
      (j) => j.jogador.id === playerId && j.papel.nome === "Mayor",
    );
    if (!mayor) {
      this.notifyObservers("erro_acao", {
        jogadorId: playerId,
        motivo: "Apenas o Mayor vivo pode usar /reveal.",
      });
      return false;
    }
    if (mayor.isMayorRevealed) {
      this.notifyObservers("erro_acao", {
        jogadorId: playerId,
        motivo: "Você já se revelou como Mayor.",
      });
      return false;
    }
    mayor.isMayorRevealed = true;
    this.notifyObservers("mayor_revealed", { mayor });
    return true;
  }

  registrarLastWill(jogadorId, texto) {
    if (this.estado !== "em_jogo") return;
    const jogador = this.jogadoresVivos.find((j) => j.jogador.id === jogadorId);
    if (!jogador) {
      this.notifyObservers("erro_last_will", {
        jogadorId,
        motivo: "Apenas jogadores vivos podem editar o testamento.",
      });
      return;
    }
    jogador.lastWill = texto.trim().slice(0, 500);
    this.notifyObservers("last_will_salvo", {
      jogadorId,
      lastWill: jogador.lastWill,
    });
  }

  startGame() {
    const numJogadores = this.jogadores.length;
    if (numJogadores < this.minJogadores || numJogadores > this.maxJogadores) {
      this.estado = "finalizado";
      this.limparTimerFase();
      clearTimeout(this.lobbyTimer);
      this.notifyObservers("falha_ao_iniciar", {
        motivo: "jogadores_insuficientes",
      });
      return;
    }

    this.estado = "em_jogo";
    this.notifyObservers("jogo_iniciando", {});

    const nomesFicticios = gerarNomesFicticios(this.jogadores);
    const listaDePapeis = sortearPapeisModoClassico(this.jogadores.length);

    const jogadoresComPapeis = [];
    nomesFicticios.forEach((jogador, i) => {
      const nomePapel = listaDePapeis[i];
      jogadoresComPapeis.push({
        jogador: jogador,
        papel: {
          nome: nomePapel,
          ...PAPEIS_DETALHES[nomePapel],
        },
        status: "vivo",
        alvoExecutioner: null,
        isMayorRevealed: false,
        alertsRemaining: PAPEIS_DETALHES[nomePapel]?.alertsRemaining,
        bulletsRemaining: PAPEIS_DETALHES[nomePapel]?.bulletsRemaining,
        lastWill: "",
      });
    });

    this.jogadores = jogadoresComPapeis;

    const executioner = this.jogadores.find(
      (j) => j.papel.nome === "Executioner",
    );
    if (executioner) {
      const alvosPossiveis = this.jogadores.filter(
        (j) =>
          j.papel.alignment.startsWith("Town") &&
          !["Jailor", "Mayor"].includes(j.papel.nome),
      );
      if (alvosPossiveis.length > 0) {
        executioner.alvoExecutioner =
          _.sample(alvosPossiveis).jogador.nomeFicticio;
      }
    }

    this.jogadoresVivos = [...this.jogadores];
    this.notifyObservers("papeis_distribuidos", {
      executionerTarget: executioner?.alvoExecutioner,
    });
    this.agendarProximaFase(() => this.iniciarDia(), 5000);
  }

  startLobbyTimer(timeoutMs, onTimerEndCallback) {
    if (this.lobbyTimer) {
      clearTimeout(this.lobbyTimer);
    }

    this.lobbyTimer = setTimeout(() => {
      this.startGame();

      if (onTimerEndCallback) {
        onTimerEndCallback();
      }
    }, timeoutMs);
  }

  limparTimerFase() {
    if (this.phaseTimer) {
      clearTimeout(this.phaseTimer);
      this.phaseTimer = null;
    }
    this.proximaFaseCallback = null;
  }

  agendarProximaFase(callback, tempoMs) {
    this.limparTimerFase();
    this.proximaFaseCallback = callback;
    this.phaseTimer = setTimeout(() => {
      this.phaseTimer = null;
      this.proximaFaseCallback = null;
      if (this.estado !== "em_jogo") return;
      callback();
    }, tempoMs);
  }

  pularFase() {
    if (this.estado === "lobby" && this.lobbyTimer) {
      clearTimeout(this.lobbyTimer);
      this.lobbyTimer = null;
      this.startGame();
      return true;
    }
    if (this.estado === "em_jogo" && this.proximaFaseCallback) {
      const cb = this.proximaFaseCallback;
      this.limparTimerFase();
      cb();
      return true;
    }
    return false;
  }

  verificarFimDeJogo(mortesFinais = []) {
    // Impede o fim por impasse se o Jester acabou de ser linchado
    if (this.jesterLinchadoInfo) {
      return false;
    }

    // Lógica de verificação de fim de jogo
    const vivos = this.jogadoresVivos;
    if (vivos.length === 0) {
      this.estado = "finalizado";
      this.notifyObservers("jogo_finalizado", {
        vencedores: "Ninguém (Empate)",
      });
      return true;
    }
    const contagemFaccao = _.countBy(
      vivos,
      (j) => j.papel.alignment.split(" ")[0],
    );
    const townVivos = contagemFaccao["Town"] || 0;
    const mafiaVivos = contagemFaccao["Mafia"] || 0;
    const neutralKillingVivos = vivos.filter(
      (j) => j.papel.alignment === "Neutral Killing",
    ).length;

    let fimDeJogo = false;
    let vencedores = null;

    if (mafiaVivos === 0 && neutralKillingVivos === 0 && townVivos > 0) {
      fimDeJogo = true;
      vencedores = "A Cidade (Town)";
    } else if (
      mafiaVivos >= townVivos &&
      mafiaVivos > 0 &&
      neutralKillingVivos === 0
    ) {
      fimDeJogo = true;
      vencedores = "A Máfia";
    } else if (townVivos === 0 && mafiaVivos === 0 && neutralKillingVivos > 0) {
      fimDeJogo = true;
      vencedores = "O Serial Killer";
    } else if (
      vivos.length === 1 &&
      vivos[0].papel.alignment.startsWith("Neutral")
    ) {
      fimDeJogo = true;
      vencedores = "Ninguém (Empate, objetivo impossível)";
    }

    // Detector de impasse (Stalemate Detector)
    if (vivos.length === 2 && neutralKillingVivos === 1 && mafiaVivos === 1) {
      fimDeJogo = true;
      vencedores = "O Serial Killer";
    } else if (
      vivos.length === 2 &&
      townVivos === 1 &&
      (mafiaVivos === 1 || neutralKillingVivos === 1)
    ) {
      const townRestante = vivos.find((j) =>
        j.papel.alignment.startsWith("Town"),
      );
      const jailorSemExec =
        townRestante.papel.nome === "Jailor" && this.jailorExecutions === 0;
      const ehTavernKeeper = townRestante.papel.nome === "Tavern Keeper";

      if (neutralKillingVivos === 1 && jailorSemExec) {
        fimDeJogo = true;
        vencedores = "O Serial Killer";
      } else if (mafiaVivos === 1 && (jailorSemExec || ehTavernKeeper)) {
        fimDeJogo = true;
        vencedores = "A Máfia";
      }
    }

    // Adicionar outras condições de vitória aqui (Executioner, Jester)

    if (fimDeJogo) {
      this.limparTimerFase();
      this.estado = "finalizado";
      this.notifyObservers("jogo_finalizado", {
        vencedores,
        vencedoresIndividuais: this.vencedoresIndividuais,
        mortesFinais,
      });
    }
    return fimDeJogo;
  }
}

module.exports = Game;
