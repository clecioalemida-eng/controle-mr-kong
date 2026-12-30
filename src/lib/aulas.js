// src/lib/aulas.js
//
// Aula diária da liderança: 24 aulas de 10 a 15 minutos, em 4 semanas de 6.
// Uma disciplina por dia; a sexta aula de cada semana é a revisão.
// A primeira resposta de cada pergunta é a certa; a tela embaralha.
//
// Mudou o NÚMERO de aulas? Atualize também _treino_aulas_total (migração 302).
const L = (l) => l.map(([a, b]) => `<div class="row"><b style="font-weight:700">${a}</b><small style="font-size:16px;color:inherit">${b}</small></div>`).join("");
const P = (l) => l.map(([n, a, b]) => `<div class="letra"><i>${n}</i><span><b>${a}</b><br>${b}</span></div>`).join("");
const F = (r, t) => `<div class="fala"><small>${r}</small>${t}</div>`;
const C = (t, h) => `<h2>${t}</h2>${h}`;
const Q = (p, o, x) => ({ p, o, x });
const V = "Visão e comando", LI = "Limpeza", PE = "Perfis", CO = "Comunicação", AP = "Aparência", RE = "Revisão";

const AULAS = [
/* ---------------- semana 1 ---------------- */
{ d: V, t: "Fazer, mandar e gerenciar", e: "Pense em uma tarefa que você sempre acaba fazendo. Escreva o pedido com as quatro partes: quem, o quê, até quando e quando você confere. Depois leia em voz alta.", c: [
  C("Três jeitos de resolver", L([["Fazer", "“Deixa que eu limpo.” Resolve agora, mas amanhã depende de você de novo."], ["Mandar", "“Vai limpar.” A pessoa faz enquanto você olha."], ["Gerenciar", "“É seu até as 19h. Eu volto para ver.” Tem dono, hora e conferência. Acontece até na sua folga."]]) + F("A pergunta da gestora", "“Se eu não estivesse aqui, isso seria feito?”")),
  C("Um pedido tem quatro partes", P([[1, "Quem", "Um nome. “Alguém” não existe."], [2, "O quê", "Diga como fica quando está pronto."], [3, "Até quando", "Uma hora certa, não “depois”."], [4, "Eu confiro", "Diga que volta. E volte."]]) + F("Fale assim", "“João, o banheiro de fora é seu: chão seco, papel e sabonete repostos, até as 19h. Às 19h eu passo lá.”"))],
  q: [Q("Sábado, 21h. O banheiro está sujo, a chapa atrasou e um garçom está perdido. O que você faz primeiro?", ["Paro 1 minuto, olho tudo e dou um dono para cada problema", "Limpo o banheiro eu mesma, porque é o mais rápido de resolver", "Vou para a chapa ajudar, porque é onde o cliente mais espera"], "Se você entra em uma tarefa, ninguém cuida das outras duas."),
      Q("O que falta neste pedido: “Alguém limpa aquela mesa”?", ["O nome, a hora e dizer que você volta para ver", "Falar mais alto, para todo mundo do salão ouvir", "Nada, quem estiver livre vai lá e limpa"], "Pedido sem nome fica sem dono.")],
  m: "Faça três pedidos com as quatro partes e volte para conferir os três." },
{ d: LI, t: "A ronda e os pontos", e: "Feche os olhos e faça a ronda de cabeça, da rua até o lixo. Escreva os três cantos da casa que mais ficam sujos e quem vai ser o dono de cada um.", c: [
  C("Quatro voltas por noite", L([["Antes de abrir", "Tudo limpo e reposto?"], ["Antes do pico, perto das 20h", "Banheiro, lixo e mesas."], ["Depois do pico, perto das 22h", "Bancadas, chão e fritadeira."], ["No fechamento", "Cada setor, com o checklist na mão."]]) + "<p style='margin-top:12px'>São 5 minutos por volta, sempre no mesmo caminho: rua, salão, banheiros, bar, cozinha, chapa e lixo.</p>"),
  C("Os cantos que escapam", L([["Salão", "Embaixo das mesas, pés das cadeiras, cardápio e potes de molho."], ["Bar", "Copos contra a luz, liquidificador e máquina de sorvete."], ["Cozinha", "Cor do óleo, micro-ondas e borracha da geladeira."], ["Chapa", "Coifa, canto da chapa e parede de trás."], ["Lixo", "Tampado, sem transbordar, com a lixeira lavada."]])),
  C("Limpo de verdade", P([[1, "Olhe de baixo para cima", "A sujeira mora embaixo e atrás."], [2, "Passe a mão", "Grudou? Não está limpo."], [3, "Cheire", "Cheiro ruim é sujeira que você não viu."]]) + "<p style='margin-top:12px'>Marcado no checklist não quer dizer limpo. Escolha dois itens por setor e vá olhar.</p>")],
  q: [Q("Na ronda, você viu o chão da cozinha engordurado. O que faz?", ["Dou um dono e uma hora, e volto para ver", "Pego o rodo e limpo, para não atrapalhar a cozinha", "Anoto para falar na reunião da semana que vem"], "Na ronda você olha, dá um dono e volta."),
      Q("O checklist do bar está todo marcado. Está tudo certo?", ["Escolho dois itens e vou olhar de perto", "Sim, se marcou é porque a pessoa fez", "Refaço o checklist inteiro com ela, item por item"], "Conferir dois itens já mostra se o resto é de verdade.")],
  m: "Faça as quatro voltas. Anote três coisas fora do padrão, quem ficou com cada uma e a que horas ficou pronta." },
{ d: PE, t: "Os quatro perfis", e: "Pense no seu próprio jeito em uma noite tranquila. Qual dos quatro aparece mais? Escreva um exemplo desta semana.", c: [
  C("Quatro jeitos de trabalhar", L([["Direto: quer resultado", "Decide rápido e fala na lata. Pode atropelar os outros."], ["Animado: quer gente", "Conversa e contagia. Pode se perder no combinado."], ["Calmo: quer paz", "É leal e constante. Pode não dizer que está mal."], ["Detalhista: quer tudo certo", "É caprichoso. Pode travar na pressa."]])),
  C("É uma pista, não um rótulo", "<p><b>Nenhum é melhor.</b> Todo mundo mistura, e muda com o dia.</p><p>Use para conversar melhor. Nunca para dizer “você é assim”, nem para contratar, punir ou promover.</p>" + F("Pense na equipe", "Quem decide rápido? Quem anima o salão? Quem é o mais constante? Quem confere duas vezes?"))],
  q: [Q("A pessoa faz tudo com capricho, mas trava na correria. Qual jeito aparece mais?", ["Detalhista", "Animado", "Direto"], "O detalhista quer tudo certo, e a pressa atrapalha."),
      Q("Para que serve saber o jeito de cada um?", ["Para conversar melhor com cada pessoa", "Para decidir quem merece ser promovido", "Para explicar à pessoa como ela é"], "É uma pista para você mudar o seu jeito de falar.")],
  m: "Observe duas pessoas hoje, sem comentar. Que jeito aparece mais em cada uma, e o que você viu que mostrou isso?" },
{ d: CO, t: "Corrigir sem brigar", e: "Escolha uma situação real desta semana, sem escrever o nome da pessoa. Escreva o fato, o efeito e o combinado. Depois fale em voz alta, como se ela estivesse na sua frente.", c: [
  C("Três passos", P([[1, "O fato", "O que você viu, sem “sempre” nem “nunca”."], [2, "O efeito", "O que causou no cliente ou no colega."], [3, "O combinado", "O que muda, e a partir de quando."]]) + F("Fale assim", "“Dois pedidos saíram sem molho hoje. O cliente ligou reclamando. A partir de agora, você confere com a comanda antes de lacrar. Pode ser?”")),
  C("O jeito também conta", L([["Em particular", "Ninguém ouve bem com plateia."], ["No mesmo dia", "Depois de uma semana, vira cobrança velha."], ["Com calma", "Está com raiva? Espere 10 minutos."], ["Elogio com motivo", "“O salão estava cheio e você manteve as mesas limpas.” “Parabéns” sozinho não ensina."]]))],
  q: [Q("É o terceiro atraso na semana. O que você diz?", ["“Foram três atrasos nesta semana. O que está acontecendo?”", "“Você sempre chega atrasado, não tem compromisso com a casa.”", "Nada por enquanto, para não criar um clima ruim"], "Fato primeiro, pergunta depois. Combine o que muda e registre no dia."),
      Q("Qual destes elogios ensina mais?", ["“Você conferiu a sacola duas vezes e nada voltou hoje.”", "“Parabéns, você é uma pessoa muito boa de serviço!”", "“Gostei muito de hoje, continue sempre assim, tá?”"], "O elogio com motivo mostra o que repetir.")],
  m: "Faça uma correção em três passos e dois elogios com motivo." },
{ d: AP, t: "O padrão da casa", e: "Vá até um espelho agora. Confira uniforme, cabelo, mãos e postura. Escreva uma coisa que você vai acertar antes de abrir.", c: [
  C("O padrão começa em você", L([["Uniforme", "Avental jeans e boné preto virado para a frente, limpos."], ["Cabelo", "Preso. Na cozinha, também coberto."], ["Mãos", "Unha curta e limpa. Na cozinha, sem esmalte, anel, pulseira ou relógio."], ["Presença", "Postura, sorriso e celular guardado."]]) + "<p style='margin-top:12px'>Olhe-se no espelho antes de olhar a equipe. Eles copiam o que você faz.</p>")],
  q: [Q("O avental do colega está sujo antes de abrir. O que você faz?", ["Chamo de lado: “Seu avental sujou. Troca antes de abrir?”", "Falo na frente de todos, para servir de exemplo", "Mando mensagem no grupo lembrando do uniforme"], "Em particular, curto e com solução."),
      Q("Quem vai mexer com comida chegou de anel e esmalte. Por que não pode?", ["Pode cair na comida e guarda sujeira", "Porque não combina com o uniforme da casa", "Porque o cliente do salão pode reparar"], "Na cozinha é regra de higiene, igual para todos.")],
  m: "Antes de abrir, confira a apresentação de todos em 3 minutos, começando por você." },
{ d: RE, t: "Revisão da semana 1", r: ["O que eu fiz esta semana que era tarefa de outra pessoa?", "Que sujeira se repetiu? Por quê?", "Que conversa eu estou adiando?"] },
/* ---------------- semana 2 ---------------- */
{ d: V, t: "Pedir com clareza", e: "Pegue três pedidos que você faz todo dia, como “arruma ali” ou “capricha”. Reescreva cada um dizendo como fica quando está pronto.", c: [
  C("Mostre como é “pronto”", "<p>“Limpa direito” cada um entende de um jeito. Diga ou mostre o resultado.</p>" + L([["Em vez de “arruma o balcão”", "“Balcão vazio, seco e com os guardanapos repostos.”"], ["Em vez de “capricha”", "“A batata sai dourada e escorrida, como esta da foto.”"]])),
  C("Confira se a pessoa entendeu", "<p>“Entendeu?” quase sempre recebe um “sim”. Peça para a pessoa contar.</p>" + F("Fale assim", "“Só para eu ver se expliquei bem: o que você vai fazer primeiro?”") + "<p style='margin-top:12px'>Um pedido de cada vez. Três juntos, e um se perde.</p>")],
  q: [Q("Como saber se a pessoa entendeu o pedido?", ["Peço para ela me contar o que vai fazer", "Pergunto “entendeu?” e espero ela dizer que sim", "Repito a mesma explicação mais devagar e mais alto"], "Quem conta com as próprias palavras mostra o que entendeu."),
      Q("Qual pedido está mais claro?", ["“Mesa 5: seca, sem farelo e com molho, em 5 minutos.”", "“Dá uma caprichada na mesa 5 quando você puder, por favor.”", "“A mesa 5 está horrível, não pode ficar desse jeito.”"], "Diz como fica pronto e até quando.")],
  m: "Em cinco pedidos de hoje, peça para a pessoa contar o que vai fazer. Quantos tinham entendido diferente?" },
{ d: LI, t: "Cozinha e fritadeira", e: "Vá até a cozinha agora. Olhe o óleo, a bancada e os panos. Escreva o que está no padrão e o que não está.", c: [
  C("Óleo: quatro sinais de troca", P([[1, "Cor", "Está escuro."], [2, "Espuma", "Faz espuma e ela não some."], [3, "Fumaça", "Solta fumaça."], [4, "Cheiro", "O cheiro está forte."]]) + "<p style='margin-top:12px'>Viu um sinal? Mande parar e trocar, com o óleo frio. O limite é 180 °C.</p>"),
  C("Cru de um lado, pronto do outro", L([["Bancada", "Limpa entre um preparo e outro."], ["Utensílio", "O que tocou no cru não toca no pronto."], ["Pano", "Um para cada área, trocado quando suja."], ["Mão", "Lavada depois de carne crua, ovo, lixo e celular."]]))],
  q: [Q("O óleo está escuro, e a casa vai encher em 20 minutos. O que você decide?", ["Paro aquela fritadeira e mando trocar com o óleo frio", "Mando completar com óleo novo e seguir até fechar", "Espero algum cliente reclamar para então trocar"], "Óleo velho estraga tudo o que entra nele. Avise o salão da demora."),
      Q("A espátula da carne crua foi parar no lanche pronto. O que você faz?", ["Descarto, troco a espátula e explico o motivo", "Passo o lanche na chapa mais um pouco e libero", "Lavo a espátula e deixo passar só desta vez"], "O cru contamina o pronto. Não dá para ver nem sentir.")],
  m: "Olhe o óleo das duas fritadeiras três vezes hoje. Anote a hora e o que viu em cada uma." },
{ d: PE, t: "O meu perfil", e: "Complete por escrito: “Meu ponto forte é…”, “Na correria eu costumo…” e “O jeito que mais me irrita é…”.", c: [
  C("E você, qual é o seu jeito?", "<p>Pense em você em uma noite cheia:</p>" + L([["Decido e saio andando?", "Direto. Cuidado para não atropelar."], ["Falo com todos ao mesmo tempo?", "Animado. Cuidado para não esquecer o combinado."], ["Seguro tudo para não incomodar?", "Calmo. Cuidado para não se sobrecarregar."], ["Confiro tudo eu mesma?", "Detalhista. Cuidado para não travar a equipe."]])),
  C("O jeito que mais irrita você", "<p>Geralmente é o contrário do seu. É com essa pessoa que você mais precisa treinar.</p>" + F("Tente assim", "Antes de reclamar, pergunte: “Ela está errada, ou só faz diferente de mim?”"))],
  q: [Q("Você gosta de conferir tudo sozinha. Qual é o risco?", ["A equipe para e fica esperando você", "Os clientes percebem e param de reclamar", "Nenhum, porque assim tudo sai do jeito certo"], "Conferir é bom. Conferir tudo segura a casa."),
      Q("Um colega faz diferente de você, mas o resultado está no padrão. O que fazer?", ["Deixar, e reconhecer o resultado", "Pedir para fazer igual a você, para padronizar", "Refazer depois, quando ele não estiver olhando"], "O padrão é o resultado. O caminho pode mudar.")],
  m: "Escreva o seu ponto forte e o seu cuidado. Pergunte a alguém de confiança: “O que eu poderia fazer diferente com a equipe?”" },
{ d: CO, t: "Ouvir de verdade", e: "Lembre de uma conversa em que você respondeu antes da hora. Escreva como faria hoje, usando “Então você está dizendo que…” e uma pergunta.", c: [
  C("Três passos para ouvir", P([[1, "Pare", "Solte o que está na mão e olhe para a pessoa."], [2, "Repita", "“Então você está dizendo que…”"], [3, "Pergunte", "“O que você acha que resolve?”"]]) + "<p style='margin-top:12px'>Não dá agora? Marque a hora: “Às 22h30 eu quero ouvir você com calma.” E cumpra.</p>"),
  C("O que fecha a conversa", L([["“Isso não é nada.”", "A pessoa não conta da próxima vez."], ["“Comigo é pior.”", "A conversa vira sobre você."], ["Responder antes do fim", "Você resolve o problema errado."]]))],
  q: [Q("No pico, um garçom diz: “Preciso falar com você, não estou bem”. O que você faz?", ["Pergunto se é urgente e marco uma hora ainda hoje", "Digo que problema pessoal fica da porta para fora", "Peço para ele mandar mensagem quando chegar em casa"], "Se for urgente, pare agora. Se não, marque e cumpra."),
      Q("A cozinheira reclama que a comanda vem incompleta. Qual a melhor resposta?", ["“Então falta informação. O que mais costuma faltar?”", "“O salão também reclama da cozinha, viu? Estão iguais.”", "“Isso acontece, a casa estava muito cheia mesmo.”"], "Repita o que ouviu e pergunte. Aí aparece a solução.")],
  m: "Tenha uma conversa de 5 minutos em que você mais pergunta do que fala. O que descobriu?" },
{ d: AP, t: "Falar disso com respeito", e: "Escreva com as suas palavras a conversa sobre cheiro forte. Leia em voz alta. Você gostaria de ouvir assim?", c: [
  C("Fale da regra, nunca do corpo", L([["Pode", "Uniforme, higiene, cabelo preso, unha, celular."], ["Não pode", "Peso, cor, tipo de cabelo, idade, sotaque, religião ou gosto pessoal."]]) + "<p style='margin-top:12px'>A mesma regra vale para todos, inclusive para você.</p>"),
  C("A conversa mais delicada", "<p>Cheiro forte ou higiene: só você e a pessoa, sem plateia e sem apelido.</p>" + F("Fale assim", "“Preciso falar de uma coisa chata, mas prefiro que você ouça de mim. Hoje eu senti um cheiro forte. Está tudo bem? Precisa de alguma coisa?”") + "<p style='margin-top:12px'>Pode ser saúde, falta de água em casa ou um uniforme só. Pergunte antes de julgar.</p>")],
  q: [Q("Um colega está com cheiro forte. Como você fala?", ["A sós, com cuidado, e pergunto se ele precisa de algo", "Peço para outro colega avisar, porque tem mais intimidade", "Falo de higiene com todos na roda e olho para ele"], "Recado por outro e indireta machucam mais."),
      Q("Qual destes assuntos você pode cobrar da equipe?", ["Cabelo preso e coberto na cozinha", "Perder peso para caber melhor no uniforme", "Alisar o cabelo para ficar mais arrumado"], "Higiene e uniforme, sim. O corpo da pessoa, nunca.")],
  m: "Confira se há avental e boné de reserva limpos na casa. Se não houver, faça o pedido hoje." },
{ d: RE, t: "Revisão da semana 2", r: ["Que pedido meu foi entendido diferente? O que faltou dizer?", "Quem eu ouvi de verdade esta semana? O que mudou depois?", "Em que momento o meu jeito atrapalhou a equipe?"] },
/* ---------------- semana 3 ---------------- */
{ d: V, t: "Delegar e cobrar", e: "Liste cinco tarefas que hoje só você faz. Marque uma para ensinar, escreva para quem e em que passo essa pessoa está.", c: [
  C("Passe a tarefa aos poucos", P([[1, "Eu faço, você olha", "Mostre e explique o porquê."], [2, "Você faz, eu olho", "Corrija na hora, com calma."], [3, "Você faz e me avisa", "Confira o resultado."], [4, "É seu", "Olhe só de vez em quando."]])),
  C("Cobrar é parte do combinado", "<p>Confira <b>antes</b> do prazo acabar, enquanto ainda dá para salvar.</p>" + F("Fale assim", "“Combinamos às 19h. São 18h40, como está? Precisa de alguma coisa?”") + "<p style='margin-top:12px'>Não devolva a tarefa para você. Se a pessoa travou, ajude a pensar e deixe com ela.</p>")],
  q: [Q("Você passou uma tarefa, e a pessoa fez pela metade. O que você faz?", ["Mostro o que faltou e deixo ela terminar", "Termino eu mesma, porque é mais rápido", "Passo para outra pessoa que faz melhor"], "Se você termina, ela aprende que você termina."),
      Q("Qual é a melhor hora de cobrar o que é para as 19h?", ["Um pouco antes, às 18h40", "Só no dia seguinte, com a cabeça fria", "A cada 5 minutos, até ficar pronto"], "Antes do prazo ainda dá para ajudar.")],
  m: "Escolha uma tarefa que só você faz e comece a ensinar para alguém, no passo 1 ou 2." },
{ d: LI, t: "Salão e banheiros", e: "Monte o rodízio do banheiro para a próxima noite cheia. Escreva o nome e o horário de cada um, a cada 30 minutos.", c: [
  C("O banheiro fala da cozinha", "<p>O cliente não vê a cozinha. Ele imagina, pelo banheiro.</p>" + P([[1, "Chão", "Seco e sem papel."], [2, "Cheiro", "Sente logo na porta."], [3, "Papel e sabonete", "Repostos antes de acabar."], [4, "Lixeira", "Com tampa e abaixo da metade."]]) + "<p style='margin-top:12px'>Em noite cheia, olhe a cada 30 minutos.</p>"),
  C("Sente na cadeira do cliente", "<p>Escolha uma mesa, sente e olhe em volta por 1 minuto.</p>" + L([["Na mesa", "Gruda? Tem farelo? O molho está cheio e limpo por fora?"], ["No cardápio", "Tem gordura ou página solta?"], ["No chão", "O que dá para ver dali?"], ["No ar", "Cheiro de fumaça ou de pano?"]]))],
  q: [Q("São 21h, a casa está cheia, e o banheiro está sem papel. O que você faz?", ["Dou um dono agora e marco quem olha a cada 30 minutos", "Reponho eu mesma e sigo atendendo as mesas até o fim", "Anoto na lista de compras para resolver amanhã cedo"], "Resolva agora e crie a rotina, para não acontecer de novo."),
      Q("Por que sentar na cadeira do cliente?", ["De lá eu vejo o que não vejo em pé", "Para descansar um pouco no meio do turno", "Para ouvir o que os clientes falam da casa"], "O ângulo muda, e a sujeira aparece.")],
  m: "Sente em três mesas diferentes. Anote uma coisa para melhorar em cada uma e dê um dono." },
{ d: PE, t: "A pessoa sob pressão", e: "Como você fica na hora do aperto? Escreva o primeiro sinal, como falar alto ou parar de ouvir, e o que vai fazer quando perceber.", c: [
  C("Na correria, o jeito aumenta", L([["O direto", "Fica ríspido. Fale pouco e dê uma decisão para ele tomar."], ["O animado", "Se espalha. Dê uma tarefa só e volte logo."], ["O calmo", "Some e guarda. Vá até ele e pergunte."], ["O detalhista", "Trava. Diga o que pode ficar para depois."]])),
  C("Primeiro a pessoa, depois a tarefa", F("Fale assim", "“Respira. Vamos por partes. Primeiro a mesa 3. O resto eu organizo.”") + "<p style='margin-top:12px'>Voz baixa acalma. Grito espalha o nervoso pela casa toda.</p><p>Choro, tremor ou falta de ar? Tire a pessoa do posto, dê água e fique perto. Se não melhorar logo, chame ajuda: SAMU 192.</p>")],
  q: [Q("O chapeiro está com oito comandas e respondeu mal ao garçom. O que você faz agora?", ["Organizo a fila com ele e converso sobre a resposta depois", "Corrijo na hora, na frente do garçom, para dar exemplo", "Troco os dois de lugar até o fim da noite"], "No pico, resolva a fila. A conversa fica para depois, no mesmo dia."),
      Q("Uma pessoa calma ficou quieta demais na correria. O que fazer?", ["Vou até ela e pergunto o que está precisando", "Deixo quieta, porque é o jeito dela trabalhar", "Peço para ela falar mais alto com a equipe"], "Quem é calmo pode estar mal e não dizer.")],
  m: "No pico de hoje, fale mais baixo que o normal e ajude uma pessoa a separar o que vem primeiro." },
{ d: CO, t: "A conversa difícil", e: "Prepare uma conversa de verdade com as quatro partes, sem escrever o nome da pessoa. Ensaie o começo três vezes em voz alta.", c: [
  C("Prepare antes de chamar", P([[1, "O fato", "Com data e número."], [2, "O que eu quero", "O que precisa mudar?"], [3, "O que eu vou ouvir", "Que pergunta eu vou fazer?"], [4, "O combinado", "O que, até quando e como vamos ver."]])),
  C("Na hora", F("Comece assim", "“Quero conversar sobre os atrasos desta semana e entender o que está acontecendo.”") + L([["A pessoa se irritou?", "“Entendo que você ficou chateado. Vamos terminar com calma.”"], ["Chorou?", "Espere. Ofereça água. Silêncio também ajuda."], ["Negou?", "Volte ao fato, sem discutir quem tem razão."]]) + "<p style='margin-top:12px'>Falta, advertência e demissão: leve para o Clécio antes. Não prometa nem ameace.</p>")],
  q: [Q("Na conversa, a pessoa diz: “Todo mundo atrasa!”. O que você responde?", ["“Agora quero falar dos seus três atrasos. O que houve?”", "“Quem mais atrasa? Me fala os nomes que eu resolvo.”", "“Não é verdade, você é o único que faz isso aqui.”"], "Volte ao fato, sem brigar e sem falar dos outros."),
      Q("O problema é sério e pode virar advertência. O que você faz?", ["Junto os fatos com data e falo com o Clécio antes", "Aviso a pessoa que na próxima ela está fora", "Resolvo sozinha, para não levar problema para ele"], "Decisão desse tamanho não se toma no calor.")],
  m: "Pense na conversa que você está adiando. Prepare as quatro partes no papel e marque o dia." },
{ d: AP, t: "Postura e exemplo", e: "Escreva três coisas que você cobra da equipe. Ao lado, seja sincera: você faz as três?", c: [
  C("A equipe copia você", L([["Celular", "Se você olha no balcão, todos olham."], ["Tom de voz", "Se você grita, a casa grita."], ["Horário", "Chegue antes. É o recado mais forte."], ["Erro", "“Fui eu que errei. Vou corrigir.” Isso ensina coragem."]])),
  C("Presença no salão", P([[1, "Costas retas", "E passo firme, sem correr."], [2, "Olhar", "Olhe nos olhos do cliente e da equipe."], [3, "Rosto", "Cansaço contagia. Calma também."]]) + F("Uma vez por hora", "Dê uma volta pelo salão só para cumprimentar e observar."))],
  q: [Q("Você errou um pedido na frente da equipe. O que faz?", ["Assumo, corrijo e digo como vou evitar", "Mudo de assunto, para não perder o respeito", "Explico que foi por causa da correria da noite"], "Assumir o erro aumenta o respeito."),
      Q("Você quer que a equipe largue o celular. Por onde começa?", ["Guardo o meu e combino a regra com todos", "Recolho o celular de todos no começo do turno", "Coloco um cartaz bem grande perto do balcão"], "Primeiro o exemplo, depois a regra.")],
  m: "Passe o turno sem celular na mão no salão. Conte quantas vezes você teve vontade de pegar." },
{ d: RE, t: "Revisão da semana 3", r: ["Que tarefa já não depende só de mim?", "Como eu fiquei na hora do aperto? E a equipe?", "O que a equipe copiou de mim esta semana?"] },
/* ---------------- semana 4 ---------------- */
{ d: V, t: "Decidir na correria", e: "Lembre do último aperto. Escreva o que aconteceu, o que você decidiu primeiro e o que faria diferente usando a ordem.", c: [
  C("A ordem da decisão", P([[1, "Segurança", "Fogo, corte, queda, alergia. Pare tudo."], [2, "Cliente esperando", "Quem espera há mais tempo?"], [3, "O que trava os outros", "Uma máquina ou um setor parado."], [4, "O resto", "Pode esperar. Anote."]]) + "<p style='margin-top:12px'>Uma decisão boa agora vale mais que a perfeita daqui a 20 minutos.</p>"),
  C("Decida, avise, confira", F("Fale assim", "“Até as 22h, a Taise ajuda no balcão. O bar faz só bebida pronta. Às 22h eu reviso.”") + "<p style='margin-top:12px'>Toda mudança tem hora para acabar. No fim da noite, anote o que causou o aperto. Isso evita o próximo.</p>")],
  q: [Q("Tudo ao mesmo tempo: óleo derramado no chão, mesa pedindo a conta e telefone tocando. O que vem primeiro?", ["O óleo no chão, antes que alguém caia", "A mesa, porque o cliente já quer ir embora", "O telefone, porque pode ser um pedido novo"], "Segurança sempre primeiro. Isole e mande limpar."),
      Q("Você mudou duas pessoas de lugar no pico. O que não pode faltar?", ["Dizer até que horas vale e voltar para rever", "Pedir desculpa para quem saiu do lugar", "Mandar a mudança no grupo para todos lerem depois"], "Mudança sem hora para acabar vira bagunça.")],
  m: "No pico, use a ordem: segurança, cliente, o que trava, o resto. Anote uma decisão que você tomou e no que deu." },
{ d: LI, t: "Geladeira e validade", e: "Vá até uma geladeira agora. Confira temperatura, etiquetas, ordem e lugar do cru. Escreva o que achou.", c: [
  C("Decore quatro números", L([["Geladeira", "Até 5 °C."], ["Freezer", "Perto de −18 °C."], ["Comida quente esperando", "Acima de 60 °C."], ["Centro da carne e do frango", "70 °C."]])),
  C("Tudo tem nome e data", P([[1, "Etiqueta", "O que é, quando abriu e até quando vale."], [2, "Ordem", "O que vence primeiro fica na frente."], [3, "Lugar", "Pronto em cima, cru embaixo."], [4, "Dúvida", "Sem data? Não usa."]]) + "<p style='margin-top:12px'>Confira também a borracha da porta, o gelo acumulado e se a porta fecha sozinha.</p>")],
  q: [Q("Você achou um molho sem etiqueta, com boa aparência. O que faz?", ["Descarto, registro a perda e vejo quem etiqueta", "Provo um pouco para saber se ainda está bom", "Coloco a data de hoje e deixo na frente"], "Sem data ninguém sabe. O gosto não avisa."),
      Q("O frango cru está na prateleira de cima da geladeira. Qual é o risco?", ["Pode pingar na comida pronta", "Pode congelar antes da hora", "Pode ficar mais seco na chapa"], "Cru sempre embaixo.")],
  m: "Abra todas as geladeiras. Anote a temperatura de cada uma e tudo o que estiver sem data." },
{ d: PE, t: "Montar a equipe da noite", e: "Monte a escala de um sábado cheio: um nome para cada setor e o motivo. Quem fica perto de quem é novo?", c: [
  C("Combine os jeitos", L([["No salão cheio", "Um animado para receber e um detalhista para conferir."], ["Na chapa", "Alguém que decide rápido, com alguém constante ao lado."], ["Com gente nova", "Coloque perto de quem tem paciência para ensinar."], ["Dois que se estranham", "Combine antes o papel de cada um."]]) + "<p style='margin-top:12px'>Primeiro vale quem sabe fazer e tem o treino em dia. O jeito ajuda a combinar.</p>"),
  C("Antes de abrir, em 5 minutos", P([[1, "Quem veio", "Falta alguém? Quem cobre?"], [2, "Quem está onde", "Um dono para cada setor."], [3, "O foco da noite", "Uma coisa só."]]) + F("Fale assim", "“Hoje o foco é a sacola conferida. Daniella, você é a dona. Eu olho às 20h e às 22h.”"))],
  q: [Q("Hoje tem um garçom novo. Com quem você o coloca?", ["Com quem sabe o serviço e tem paciência", "Com quem é mais rápido, para ele pegar o ritmo", "Sozinho em poucas mesas, para aprender na prática"], "Quem ensina bem adianta semanas."),
      Q("Quantos focos a noite deve ter?", ["Um só, para todos lembrarem", "Um para cada pessoa da equipe", "Todos os que deram problema na semana"], "Quem tem dez focos não tem nenhum.")],
  m: "Monte a noite no papel antes de abrir: quem está onde, por quê e qual é o foco." },
{ d: CO, t: "Acalmar um conflito", e: "Ensaie em voz alta: dois colegas discutem por causa de um pedido errado. O que você diz para cada um? Escreva a frase que junta os dois no fato.", c: [
  C("Dois colegas brigando", P([[1, "Separe", "Longe do cliente, um para cada lado."], [2, "Ouça um de cada vez", "O mesmo tempo para os dois."], [3, "Junte no fato", "“O pedido saiu errado. Como a gente evita?”"], [4, "Combine", "Os dois dizem o que vão fazer."]]) + "<p style='margin-top:12px'>Não escolha um lado na frente do outro.</p>"),
  C("Quando não é só um conflito", "<p>Agressão, ameaça, assédio ou preconceito <b>não se resolve com conversa entre os dois</b>.</p>" + P([[1, "Proteja", "Separe e fique com quem sofreu."], [2, "Avise", "Chame o Clécio na mesma hora."], [3, "Anote", "Hora, quem estava e o que foi dito."]]) + "<p style='margin-top:12px'>Perigo agora? Ligue 190.</p>")],
  q: [Q("Dois colegas discutem alto no salão. O que vem primeiro?", ["Separo os dois, longe dos clientes", "Descubro ali mesmo quem começou a briga", "Deixo que se resolvam, porque são adultos"], "Primeiro separe. Depois ouça cada um."),
      Q("Uma funcionária conta que um colega faz comentários sobre o corpo dela. O que você faz?", ["Acolho, protejo e chamo o Clécio na hora", "Junto os dois para fazerem as pazes logo", "Peço para ela ignorar, que isso logo passa"], "Isso é assédio. Não se resolve com um aperto de mão.")],
  m: "Pense em dois colegas que se estranham. Converse com cada um, separado, e pergunte: “O que ajudaria vocês a trabalhar melhor?”" },
{ d: AP, t: "A casa vista da rua", e: "Saia, atravesse e olhe a casa por 2 minutos. Escreva o que convida a entrar e o que afasta.", c: [
  C("Atravesse a praça e olhe", "<p>Veja a casa como quem nunca entrou:</p>" + L([["Luz", "O letreiro e o totem estão acesos e limpos?"], ["Entrada", "Calçada varrida, porta e vidro sem marca de mão?"], ["Primeira mesa", "Limpa, montada e convidando a sentar?"], ["Primeira pessoa", "Alguém olha e sorri em até 1 minuto?"]])),
  C("O que o cliente leva embora", "<p>Ele lembra do começo e do fim. Cuide dos dois.</p>" + F("Na saída", "“Obrigada por vir. Estava tudo certo? Esperamos vocês na próxima.”") + "<p style='margin-top:12px'>A sacola do delivery é a fachada na casa do cliente: limpa, lacrada e com o nome certo.</p>")],
  q: [Q("Um cliente entrou, e ninguém olhou para ele. Qual é a solução que dura?", ["Definir quem recebe na porta em cada horário", "Correr para receber todo mundo eu mesma", "Pedir para a equipe prestar mais atenção na porta"], "Sem dono, a porta é de ninguém."),
      Q("Por que o fim do atendimento importa tanto?", ["É uma das coisas que o cliente mais lembra", "Porque é quando o cliente confere a conta", "Porque é a hora de liberar a mesa mais rápido"], "O começo e o fim ficam na memória.")],
  m: "Tire três fotos da casa vista da rua: antes de abrir, no pico e no fim. O que você mudaria?" },
{ d: RE, t: "Revisão da semana 4", r: ["O que eu faço hoje diferente de quatro semanas atrás?", "O que já funciona na minha folga?", "Em que eu ainda quero crescer?"] },
];

const SEMANA = 6; // aulas por semana
// As duas perguntas para fixar: uma da aula de ontem e uma de dias atrás.
function paraFixar(n) {
  const antes = AULAS.slice(0, n).map((a, i) => ({ a, i })).filter((x) => x.a.q);
  if (!antes.length) return [];
  const um = antes[antes.length - 1], outro = antes[antes.length - 4] || antes[antes.length - 2] || um;
  return um === outro ? um.a.q.map((q) => ({ ...q, de: um.a.t })) : [{ ...outro.a.q[1], de: outro.a.t }, { ...um.a.q[0], de: um.a.t }];
}
// Todas as perguntas da aula n (0 a 23). A revisão pega uma de cada dia.
function perguntasDa(n) {
  const a = AULAS[n];
  if (!a.q) return AULAS.slice(n - 5, n).map((x, i) => ({ ...x.q[(n + i) % 2], de: x.t }));
  return [...a.q, ...paraFixar(n)];
}
export { AULAS, SEMANA, perguntasDa };
