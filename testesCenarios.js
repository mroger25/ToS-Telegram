const assert = require("assert");
const Game = require("./game.js");
const { PAPEIS_DETALHES } = require("./papeisClassico.js");

const NOMES = [
  "Alice",
  "Bruno",
  "Carla",
  "Diego",
  "Elena",
  "Fabio",
  "Gabi",
  "Hugo",
  "Iris",
  "Joao",
];

function criarCenario(papeis, { dia = 2, fase = "noite" } = {}) {
  const game = new Game("teste-fixo", "Cenário Fixo");
  const eventos = [];
  game.addObserver({
    update(evento, dados) {
      eventos.push({ evento, dados });
    },
  });
  game.agendarProximaFase = () => {};
  game.estado = "em_jogo";
  game.dia = dia;
  game.fase = fase;

  game.jogadores = papeis.map((nomePapel, i) => ({
    jogador: { id: i + 1, nome: `P${i + 1}`, nomeFicticio: NOMES[i] },
    papel: { nome: nomePapel, ...PAPEIS_DETALHES[nomePapel] },
    status: "vivo",
    alvoExecutioner: null,
    isMayorRevealed: false,
    alertsRemaining: PAPEIS_DETALHES[nomePapel]?.alertsRemaining,
    bulletsRemaining: PAPEIS_DETALHES[nomePapel]?.bulletsRemaining,
    lastWill: "",
  }));
  game.jogadoresVivos = [...game.jogadores];

  return { game, eventos, p: game.jogadores };
}

const cenarios = [
  {
    nome: "1. Defesa Básica segura Vigilante e Mafioso contra SK",
    run() {
      const {
        game,
        p: [vig, sk, maf],
      } = criarCenario(["Vigilante", "Serial Killer", "Mafioso"]);
      game.registrarAcaoNoturna(vig.jogador.id, sk.jogador.nomeFicticio);
      game.registrarAcaoNoturna(maf.jogador.id, sk.jogador.nomeFicticio);
      const res = game.processarAcoesNoturnas();

      assert.ok(
        !res.mortes.includes(sk.jogador.nomeFicticio),
        "SK não deveria morrer",
      );
      assert.strictEqual(
        vig.bulletsRemaining,
        2,
        "Vigilante deve gastar 1 bala",
      );
      assert.ok(
        res.resultadosPrivados.some(
          (r) => r.jogadorId === sk.jogador.id && r.mensagem.includes("defesa"),
        ),
        "SK deveria receber aviso de defesa alta",
      );
    },
  },
  {
    nome: "2. Doctor salva alvo contra Máfia e SK simultaneamente",
    run() {
      const {
        game,
        p: [doc, sheriff, maf, sk],
      } = criarCenario(["Doctor", "Sheriff", "Mafioso", "Serial Killer"]);
      game.registrarAcaoNoturna(doc.jogador.id, sheriff.jogador.nomeFicticio);
      game.registrarAcaoNoturna(maf.jogador.id, sheriff.jogador.nomeFicticio);
      game.registrarAcaoNoturna(sk.jogador.id, sheriff.jogador.nomeFicticio);
      const res = game.processarAcoesNoturnas();

      assert.ok(
        !res.mortes.includes(sheriff.jogador.nomeFicticio),
        "Sheriff deveria sobreviver",
      );
      assert.ok(
        res.resultadosPrivados.some(
          (r) =>
            r.jogadorId === doc.jogador.id && r.mensagem.includes("salvá-lo"),
        ),
        "Doctor deveria ser avisado que salvou o alvo",
      );
    },
  },
  {
    nome: "3. Doctor só se autocura 1 vez e não cura Mayor revelado",
    run() {
      const {
        game,
        p: [doc, mayor, sk],
      } = criarCenario(["Doctor", "Mayor", "Serial Killer"]);
      // 1ª autocura funciona
      game.registrarAcaoNoturna(doc.jogador.id, doc.jogador.nomeFicticio);
      game.registrarAcaoNoturna(sk.jogador.id, doc.jogador.nomeFicticio);
      let res = game.processarAcoesNoturnas();
      assert.ok(
        !res.mortes.includes(doc.jogador.nomeFicticio),
        "1ª autocura deve salvar",
      );

      // Não cura Mayor revelado
      game.iniciarNoite();
      mayor.isMayorRevealed = true;
      game.registrarAcaoNoturna(doc.jogador.id, mayor.jogador.nomeFicticio);
      game.registrarAcaoNoturna(sk.jogador.id, mayor.jogador.nomeFicticio);
      res = game.processarAcoesNoturnas();
      assert.ok(
        res.mortes.includes(mayor.jogador.nomeFicticio),
        "Mayor revelado não pode ser curado",
      );

      // 2ª autocura falha
      game.iniciarNoite();
      game.registrarAcaoNoturna(doc.jogador.id, doc.jogador.nomeFicticio);
      game.registrarAcaoNoturna(sk.jogador.id, doc.jogador.nomeFicticio);
      res = game.processarAcoesNoturnas();
      assert.ok(
        res.mortes.includes(doc.jogador.nomeFicticio),
        "2ª autocura deve falhar",
      );
    },
  },
  {
    nome: "4. GF ordena ataque: Mafioso morre no Veteran e GF não aparece no Lookout",
    run() {
      const {
        game,
        p: [gf, maf, lookout, vet],
      } = criarCenario(["Godfather", "Mafioso", "Lookout", "Veteran"]);
      game.registrarAlerta(vet.jogador.id);
      game.registrarAcaoNoturna(gf.jogador.id, vet.jogador.nomeFicticio);
      game.registrarAcaoNoturna(maf.jogador.id, lookout.jogador.nomeFicticio); // ordem do GF prevalece
      game.registrarAcaoNoturna(lookout.jogador.id, vet.jogador.nomeFicticio);
      const res = game.processarAcoesNoturnas();

      assert.ok(
        res.mortes.includes(maf.jogador.nomeFicticio),
        "Mafioso deveria morrer no alerta",
      );
      assert.ok(
        !res.mortes.includes(gf.jogador.nomeFicticio),
        "GF não deveria sair de casa",
      );
      assert.ok(
        res.mortes.includes(lookout.jogador.nomeFicticio),
        "Lookout deveria morrer ao visitar o Veteran em alerta",
      );

      const msgLookout =
        res.resultadosPrivados.find((r) => r.jogadorId === lookout.jogador.id)
          ?.mensagem || "";
      assert.ok(
        msgLookout.includes(maf.jogador.nomeFicticio),
        "Lookout deveria ver o Mafioso",
      );
      assert.ok(
        !msgLookout.includes(gf.jogador.nomeFicticio),
        "Lookout NÃO deveria ver o GF",
      );
      assert.ok(
        !msgLookout.includes(lookout.jogador.nomeFicticio),
        "Lookout NÃO deveria ver a si mesmo",
      );
    },
  },
  {
    nome: "5. Sem Mafioso vivo, Veteran (Powerful) mata o Godfather (Basic)",
    run() {
      const {
        game,
        p: [gf, vet, lookout],
      } = criarCenario(["Godfather", "Veteran", "Lookout"]);
      game.registrarAlerta(vet.jogador.id);
      game.registrarAcaoNoturna(gf.jogador.id, vet.jogador.nomeFicticio);
      game.registrarAcaoNoturna(lookout.jogador.id, vet.jogador.nomeFicticio);
      const res = game.processarAcoesNoturnas();

      assert.ok(
        res.mortes.includes(gf.jogador.nomeFicticio),
        "Powerful deve matar Basic",
      );
      const msgLookout =
        res.resultadosPrivados.find((r) => r.jogadorId === lookout.jogador.id)
          ?.mensagem || "";
      assert.ok(
        msgLookout.includes(gf.jogador.nomeFicticio),
        "Lookout deve ver o GF quando ele vai sozinho",
      );
    },
  },
  {
    nome: "6. Tavern Keeper bloqueia Mafioso, morre para SK livre, mas sobrevive ao SK preso",
    run() {
      // SK livre
      let c = criarCenario(["Tavern Keeper", "Serial Killer", "Sheriff"]);
      c.game.registrarAcaoNoturna(
        c.p[0].jogador.id,
        c.p[1].jogador.nomeFicticio,
      );
      c.game.registrarAcaoNoturna(
        c.p[1].jogador.id,
        c.p[2].jogador.nomeFicticio,
      );
      let res = c.game.processarAcoesNoturnas();
      assert.ok(
        res.mortes.includes(c.p[0].jogador.nomeFicticio),
        "TK deveria morrer ao bloquear SK livre",
      );
      assert.ok(
        !res.mortes.includes(c.p[2].jogador.nomeFicticio),
        "Sheriff não deveria ser atacado",
      );

      // SK preso
      c = criarCenario(
        ["Tavern Keeper", "Serial Killer", "Sheriff", "Jailor"],
        { fase: "discussao" },
      );
      c.game.registrarPrisao(c.p[3].jogador.id, c.p[1].jogador.nomeFicticio);
      c.game.iniciarNoite();
      c.game.registrarAcaoNoturna(
        c.p[0].jogador.id,
        c.p[1].jogador.nomeFicticio,
      );
      res = c.game.processarAcoesNoturnas();
      assert.ok(
        !res.mortes.includes(c.p[0].jogador.nomeFicticio),
        "TK não deve morrer para SK preso",
      );
    },
  },
  {
    nome: "7. Prisão bloqueia ação/Máfia, poupa bala do Vigilante e zera execuções ao matar Town",
    run() {
      const {
        game,
        eventos,
        p: [jailor, maf, framer, vig, sheriff],
      } = criarCenario(
        ["Jailor", "Mafioso", "Framer", "Vigilante", "Sheriff"],
        { fase: "discussao" },
      );
      game.registrarPrisao(jailor.jogador.id, maf.jogador.nomeFicticio);
      game.iniciarNoite();

      game.registrarAcaoNoturna(maf.jogador.id, sheriff.jogador.nomeFicticio);
      assert.ok(
        !game.acoesNoturnas.has(maf.jogador.id),
        "Preso não pode registrar ação",
      );

      game.processarMensagemPrivada(maf.jogador.id, "socorro mafia");
      assert.ok(
        !eventos.some((e) => e.evento === "mensagem_mafia"),
        "Chat da Máfia não pode vazar da prisão",
      );
      assert.ok(
        eventos.some((e) => e.evento === "mensagem_prisao"),
        "Mensagem deve ir ao Jailor",
      );

      game.registrarAcaoNoturna(vig.jogador.id, maf.jogador.nomeFicticio);
      let res = game.processarAcoesNoturnas();
      assert.ok(
        !res.mortes.includes(maf.jogador.nomeFicticio),
        "Alvo preso não pode morrer",
      );
      assert.strictEqual(
        vig.bulletsRemaining,
        3,
        "Vigilante não deve gastar bala em alvo preso",
      );

      // Execução de Town zera execuções
      game.fase = "discussao";
      game.registrarPrisao(jailor.jogador.id, sheriff.jogador.nomeFicticio);
      game.iniciarNoite();
      game.registrarExecucao(jailor.jogador.id);
      res = game.processarAcoesNoturnas();
      assert.ok(
        res.mortes.includes(sheriff.jogador.nomeFicticio),
        "Sheriff preso deve morrer executado",
      );
      assert.strictEqual(
        game.jailorExecutions,
        0,
        "Execuções devem zerar ao executar Town",
      );
    },
  },
  {
    nome: "8. Vigilante com culpa não atira na noite do suicídio",
    run() {
      const {
        game,
        p: [vig, sheriff, doc],
      } = criarCenario(["Vigilante", "Sheriff", "Doctor"]);
      game.vigilantesComCulpa.add(vig.jogador.id);
      game.registrarAcaoNoturna(vig.jogador.id, doc.jogador.nomeFicticio);
      const res = game.processarAcoesNoturnas();

      assert.ok(
        res.mortes.includes(vig.jogador.nomeFicticio),
        "Vigilante deve morrer de culpa",
      );
      assert.ok(
        !res.mortes.includes(doc.jogador.nomeFicticio),
        "Vigilante com culpa não deve atirar",
      );
    },
  },
  {
    nome: "9. Mayor revelado tem voto peso 3 na indicação e no julgamento",
    run() {
      const {
        game,
        p: [mayor, alvo, c, d],
      } = criarCenario(["Mayor", "Mafioso", "Sheriff", "Doctor"], {
        fase: "discussao",
      });
      game.revealMayor(mayor.jogador.id);
      game.iniciarVotacao();
      game.registrarVoto(mayor.jogador.id, alvo.jogador.nomeFicticio);
      game.processarVotos();
      assert.strictEqual(
        game.fase,
        "defesa",
        "3 votos do Mayor devem atingir maioria em 4 vivos",
      );

      game.iniciarJulgamento();
      game.registrarVotoJulgamento(mayor.jogador.id, "culpado");
      game.registrarVotoJulgamento(c.jogador.id, "inocente");
      game.registrarVotoJulgamento(d.jogador.id, "inocente");
      game.processarJulgamento();
      assert.strictEqual(
        game.fase,
        "ultimas_palavras",
        "3 culpado x 2 inocente deve condenar",
      );
    },
  },
  {
    nome: "10. Executioner vence no linchamento do alvo e vira Jester se alvo morrer à noite",
    run() {
      // Vitória no linchamento
      let c = criarCenario(["Executioner", "Sheriff", "Doctor", "Mafioso"], {
        fase: "julgamento",
      });
      c.p[0].alvoExecutioner = c.p[1].jogador.nomeFicticio;
      c.game.jogadorEmJulgamento = c.p[1];
      c.game.executarLinchamento();
      assert.ok(
        c.eventos.some((e) => e.evento === "executioner_venceu"),
        "Executioner deve vencer",
      );
      assert.ok(
        c.game.vencedoresIndividuais.some((v) =>
          v.includes(c.p[0].jogador.nomeFicticio),
        ),
        "Executioner deve constar nos vencedores individuais",
      );

      // Transformação em Jester
      c = criarCenario(["Executioner", "Sheriff", "Mafioso"]);
      c.p[0].alvoExecutioner = c.p[1].jogador.nomeFicticio;
      c.game.registrarAcaoNoturna(
        c.p[2].jogador.id,
        c.p[1].jogador.nomeFicticio,
      );
      c.game.processarAcoesNoturnas();
      assert.strictEqual(
        c.p[0].papel.nome,
        "Jester",
        "Executioner deve virar Jester",
      );
      assert.ok(c.eventos.some((e) => e.evento === "executioner_virou_jester"));
    },
  },
  {
    nome: "11. Jester inclui abstenção como alvo e faz haunt aleatório no fallback",
    run() {
      const {
        game,
        p: [jester, v1, v2, abs, inoc],
      } = criarCenario(["Jester", "Sheriff", "Doctor", "Lookout", "Mafioso"], {
        fase: "julgamento",
      });
      game.jogadorEmJulgamento = jester;
      game.registrarVotoJulgamento(v1.jogador.id, "culpado");
      game.registrarVotoJulgamento(v2.jogador.id, "culpado");
      game.registrarVotoJulgamento(abs.jogador.id, "abster");
      game.registrarVotoJulgamento(inoc.jogador.id, "inocente");
      game.executarLinchamento();

      const eleitoresIds = game.jesterLinchadoInfo.eleitores.map(
        (e) => e.jogador.id,
      );
      assert.ok(
        eleitoresIds.includes(abs.jogador.id),
        "Quem se absteve deve ser alvo válido",
      );
      assert.ok(
        !eleitoresIds.includes(inoc.jogador.id),
        "Quem votou inocente não pode ser alvo",
      );

      // Sem registrarHaunt -> deve sortear 1 dos eleitores
      const res = game.processarAcoesNoturnas();
      assert.strictEqual(
        res.mortes.length,
        1,
        "Fallback do Jester deve matar exatamente 1",
      );
      const morto = game.jogadores.find(
        (j) => j.jogador.nomeFicticio === res.mortes[0],
      );
      assert.ok(
        eleitoresIds.includes(morto.jogador.id),
        "Vítima deve estar entre os eleitores",
      );
      assert.strictEqual(
        game.jesterLinchadoInfo,
        null,
        "Info do Jester deve ser limpa",
      );
    },
  },
  {
    nome: "12. Promoção em cascata da Máfia (GF -> Mafioso -> Framer)",
    run() {
      const {
        game,
        p: [gf, maf, framer, sheriff, doc],
      } = criarCenario(
        ["Godfather", "Mafioso", "Framer", "Sheriff", "Doctor"],
        { fase: "julgamento" },
      );
      game.jogadorEmJulgamento = gf;
      game.executarLinchamento();
      assert.strictEqual(maf.papel.nome, "Godfather", "Mafioso deve virar GF");

      game.jogadorEmJulgamento = maf;
      game.executarLinchamento();
      assert.strictEqual(
        framer.papel.nome,
        "Mafioso",
        "Framer deve virar Mafioso",
      );
    },
  },
  {
    nome: "13. Framer engana Sheriff e Investigator; GF sem frame aparece inocente",
    run() {
      const {
        game,
        p: [framer, doc, s1, inv, s2, gf],
      } = criarCenario([
        "Framer",
        "Doctor",
        "Sheriff",
        "Investigator",
        "Sheriff",
        "Godfather",
      ]);
      game.registrarAcaoNoturna(framer.jogador.id, doc.jogador.nomeFicticio);
      game.registrarAcaoNoturna(s1.jogador.id, doc.jogador.nomeFicticio);
      game.registrarAcaoNoturna(inv.jogador.id, doc.jogador.nomeFicticio);
      game.registrarAcaoNoturna(s2.jogador.id, gf.jogador.nomeFicticio);
      const res = game.processarAcoesNoturnas();

      const msgS1 = res.resultadosPrivados.find(
        (r) => r.jogadorId === s1.jogador.id,
      ).mensagem;
      const msgInv = res.resultadosPrivados.find(
        (r) => r.jogadorId === inv.jogador.id,
      ).mensagem;
      const msgS2 = res.resultadosPrivados.find(
        (r) => r.jogadorId === s2.jogador.id,
      ).mensagem;

      assert.ok(
        msgS1.includes("suspeito"),
        "Doctor incriminado deve aparecer suspeito",
      );
      assert.ok(
        msgInv.includes("Framer, Vampire, or Jester."),
        "Investigator deve ler grupo do Framer",
      );
      assert.ok(msgS2.includes("inocente"), "GF tem imunidade de detecção");
    },
  },
  {
    nome: "14. Stalemate Detector e condições de empate",
    run() {
      // GF vs SK -> SK
      let c = criarCenario(["Godfather", "Serial Killer"]);
      c.game.verificarFimDeJogo();
      assert.strictEqual(c.eventos.at(-1)?.dados.vencedores, "O Serial Killer");

      // Mafioso vs Tavern Keeper -> Máfia
      c = criarCenario(["Mafioso", "Tavern Keeper"]);
      c.game.verificarFimDeJogo();
      assert.strictEqual(c.eventos.at(-1)?.dados.vencedores, "A Máfia");

      // SK vs Jailor sem execuções -> SK
      c = criarCenario(["Serial Killer", "Jailor"]);
      c.game.jailorExecutions = 0;
      c.game.verificarFimDeJogo();
      assert.strictEqual(c.eventos.at(-1)?.dados.vencedores, "O Serial Killer");

      // 0 vivos -> Empate
      c = criarCenario(["Sheriff"]);
      c.p[0].status = "morto";
      c.game.jogadoresVivos = [];
      c.game.verificarFimDeJogo();
      assert.strictEqual(
        c.eventos.at(-1)?.dados.vencedores,
        "Ninguém (Empate)",
      );

      // 1 Jester vivo -> Empate (objetivo impossível)
      c = criarCenario(["Jester"]);
      c.game.verificarFimDeJogo();
      assert.strictEqual(
        c.eventos.at(-1)?.dados.vencedores,
        "Ninguém (Empate, objetivo impossível)",
      );
    },
  },
  {
    nome: "15. Séance do Medium e chat dos mortos isolados corretamente",
    run() {
      const {
        game,
        eventos,
        p: [medMorto, alvo, outroVivo, medVivo, outroMorto],
      } = criarCenario(["Medium", "Sheriff", "Doctor", "Medium", "Lookout"], {
        fase: "discussao",
      });
      medMorto.status = "morto";
      outroMorto.status = "morto";
      game.jogadoresVivos = [alvo, outroVivo, medVivo];

      game.registrarSeance(medMorto.jogador.id, alvo.jogador.nomeFicticio);
      game.iniciarNoite();
      game.processarMensagemPrivada(medMorto.jogador.id, "Oi do além");
      assert.ok(
        eventos.some(
          (e) =>
            e.evento === "mensagem_seance" &&
            e.dados.destinatarioId === alvo.jogador.id,
        ),
        "Alvo deveria receber séance",
      );
      assert.ok(
        !eventos.some(
          (e) =>
            e.evento === "mensagem_seance" &&
            e.dados.destinatarioId === outroVivo.jogador.id,
        ),
        "Outro vivo não deve receber séance",
      );

      game.processarMensagemPrivada(outroMorto.jogador.id, "Fui morto pelo SK");
      const destMortos = eventos
        .filter((e) => e.evento === "mensagem_chat_mortos")
        .map((e) => e.dados.destinatarioId);
      assert.ok(
        destMortos.includes(medMorto.jogador.id),
        "Medium morto deve ouvir mortos",
      );
      assert.ok(
        destMortos.includes(medVivo.jogador.id),
        "Medium vivo deve ouvir mortos",
      );
      assert.ok(
        !destMortos.includes(outroVivo.jogador.id),
        "Vivo comum não pode ouvir mortos",
      );
    },
  },
  {
    nome: "16. Last Will limita a 500 caracteres e bloqueia jogador morto",
    run() {
      const {
        game,
        eventos,
        p: [vivo, morto],
      } = criarCenario(["Sheriff", "Doctor"]);
      morto.status = "morto";
      game.jogadoresVivos = [vivo];

      game.registrarLastWill(vivo.jogador.id, "a".repeat(600));
      assert.strictEqual(
        vivo.lastWill.length,
        500,
        "Testamento deve truncar em 500 chars",
      );

      game.registrarLastWill(morto.jogador.id, "editar depois de morto");
      assert.strictEqual(
        morto.lastWill,
        "",
        "Morto não pode editar testamento",
      );
      assert.ok(eventos.some((e) => e.evento === "erro_last_will"));
    },
  },
  {
    nome: "17. Jailor não executa na Noite 1 e roleblock envia aviso ao alvo",
    run() {
      const {
        game,
        eventos,
        p: [jailor, maf, tk, lookout],
      } = criarCenario(["Jailor", "Mafioso", "Tavern Keeper", "Lookout"], {
        dia: 1,
        fase: "discussao",
      });
      game.registrarPrisao(jailor.jogador.id, maf.jogador.nomeFicticio);
      game.iniciarNoite();
      const executouN1 = game.registrarExecucao(jailor.jogador.id);
      assert.strictEqual(
        executouN1,
        false,
        "Jailor não pode executar na Noite 1",
      );
      assert.ok(eventos.some((e) => e.evento === "erro_acao"));

      game.registrarAcaoNoturna(tk.jogador.id, lookout.jogador.nomeFicticio);
      game.registrarAcaoNoturna(lookout.jogador.id, maf.jogador.nomeFicticio);
      const res = game.processarAcoesNoturnas();
      assert.ok(
        !res.mortes.includes(maf.jogador.nomeFicticio),
        "Mafioso preso deve sobreviver na N1",
      );
      assert.strictEqual(
        game.jailorExecutions,
        3,
        "Não deve consumir execução na N1",
      );
      assert.ok(
        res.resultadosPrivados.some(
          (r) =>
            r.jogadorId === lookout.jogador.id &&
            r.mensagem.includes("bloqueado"),
        ),
        "Lookout bloqueado deve ser avisado",
      );

      // Na Noite 2 já pode executar
      game.dia = 2;
      game.fase = "discussao";
      game.registrarPrisao(jailor.jogador.id, maf.jogador.nomeFicticio);
      game.iniciarNoite();
      const executouN2 = game.registrarExecucao(jailor.jogador.id);
      assert.strictEqual(
        executouN2,
        true,
        "Jailor deve poder executar a partir da Noite 2",
      );
    },
  },
  {
    nome: "18. Chat diurno anônimo respeita fases, defesa e mortos",
    run() {
      const {
        game,
        eventos,
        p: [vivo1, vivo2, morto],
      } = criarCenario(["Sheriff", "Doctor", "Lookout"], { fase: "discussao" });
      morto.status = "morto";
      game.jogadoresVivos = [vivo1, vivo2];

      // Discussão: vivo fala no grupo; morto fica no chat dos mortos
      game.processarMensagemPrivada(vivo1.jogador.id, "Sou Sheriff");
      game.processarMensagemPrivada(morto.jogador.id, "Fui morto!");
      assert.ok(
        eventos.some(
          (e) =>
            e.evento === "mensagem_chat_dia" &&
            e.dados.nomeRemetente === vivo1.jogador.nomeFicticio,
        ),
      );
      assert.ok(
        !eventos.some(
          (e) =>
            e.evento === "mensagem_chat_dia" &&
            e.dados.nomeRemetente === morto.jogador.nomeFicticio,
        ),
      );

      // Defesa: apenas o acusado pode falar
      game.fase = "defesa";
      game.jogadorEmJulgamento = vivo1;
      eventos.length = 0;
      game.processarMensagemPrivada(vivo2.jogador.id, "tentando interromper");
      game.processarMensagemPrivada(vivo1.jogador.id, "Sou inocente!");
      assert.strictEqual(
        eventos.filter((e) => e.evento === "mensagem_chat_dia").length,
        1,
      );
      assert.ok(
        eventos.some(
          (e) =>
            e.evento === "erro_acao" && e.dados.jogadorId === vivo2.jogador.id,
        ),
      );
    },
  },
];

let passou = 0;
let falhou = 0;

for (const c of cenarios) {
  try {
    c.run();
    console.log(`PASS | ${c.nome}`);
    passou++;
  } catch (err) {
    console.log(`FAIL | ${c.nome}\n       -> ${err.message}`);
    falhou++;
  }
}

console.log(
  `\nResumo: ${passou} PASS, ${falhou} FAIL (total: ${cenarios.length})`,
);
if (falhou > 0) process.exit(1);
