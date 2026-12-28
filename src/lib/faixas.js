// src/lib/faixas.js
//
// Faixas do Samurai Kong: branca, amarela, verde, roxa e preta. Aqui ficam
// os desenhos, os treinos de cada faixa, a lista da prova prática e o plano
// de carreira. As perguntas do treino da SEMANA moram no banco.
//
// Mudou o NÚMERO de perguntas ou o mínimo? Atualize também treino_fases no
// Supabase (migração 294), que é quem calcula a nota.
import { TREINOS, B, DES, lanche, q, ordem, monta, linhaCard, passos, fala } from "./treinos";

// Nome, cor, contorno.
const FX={branca:['Branca','#ffffff','#cfc3ae','#b9ab92'],amarela:['Amarela','#ffc93c','#d99a11','#8a5a00'],verde:['Verde','#2f8f5b','#1f6b45','#123d27'],roxa:['Roxa','#7d4bb0','#58308a','#3a1d61'],preta:['Preta','#2b2422','#100c0b','#000']};
const ORDEM=['branca','amarela','verde','roxa','preta'];
const DIZ={branca:'Acabou de chegar',amarela:'Sabe o básico',verde:'Faz bem e rápido',roxa:'Sabe outro setor',preta:'Ensina os outros'};
const laco=f=>{const c=FX[f];return `<svg class="fx" width="84" height="30" viewBox="0 0 112 40" role="img" aria-label="Faixa ${c[0].toLowerCase()}"><path d="M52 20l-16 18l11 1l13 -15zM60 20l16 18l-11 1l-13 -15z" fill="${c[1]}" stroke="${c[2]}" stroke-width="2"/><rect x="2" y="7" width="108" height="15" rx="4" fill="${c[1]}" stroke="${c[2]}" stroke-width="2"/><path d="M8 14.500h38M66 14.500h38" stroke="${c[2]}" stroke-width="1.500"/><rect x="46" y="3" width="20" height="23" rx="6" fill="${c[1]}" stroke="${c[2]}" stroke-width="2.500"/></svg>`};
// O mascote da logo, de samurai. Os desenhos ficam em public/treino.
const kong=f=>`<img class="kong" src="/treino/kong-${f}.webp" alt="" width="232" height="335">`;

/* ---------- treinos das faixas ---------- */
const pic=s=>s.replace('<svg','<svg class="pic"');
const fig=(p,f,w,x)=>({t:'fig',p,f,w,x});
const cartao=(d,h,t)=>`${d}<h2>${h}</h2>${t}`;
const P=t=>`<p>${t}</p>`;
const ENSINAR=passos([['1','Mostre.','Você faz, e a pessoa olha.'],['2','Faça junto.','Os dois fazem, lado a lado.'],['3','Deixe fazer.','A pessoa faz, e você olha de perto.']]);
const ensino=ordem('Como você ensina uma pessoa nova?',['Mostro como se faz','Faço junto com ela','Deixo ela fazer e fico olhando','Digo o que ficou bom e o que melhorar'],'Mostre, faça junto, deixe fazer. No fim, converse.');

const SUBIR={
'garcom.verde':{n:'Venda mais e resolva bem',min:80,cards:[
 cartao(pic(DES.gerente),'Olhe a mesa antes de falar',P('Casal gosta de dividir. Criança gosta de sorvete colorido. Grupo de amigos gosta de balde e petisco.')),
 cartao(lanche(B.xbac.c,'pic'),'Ofereça um passo a mais',P('Pediu X-Salada Especial?')+fala('Fale assim','“Com bacon fica só 4 reais a mais. Quer?”')),
 cartao(pic(DES.cozinha),'A batata vai primeiro',P('O sino tocou? Leve a batata na hora. Não espere o lanche.')),
 cartao(pic(DES.caixa),'Nunca ande de mão vazia',P('Foi levar um prato? Volte com os copos da outra mesa.')),
 cartao(kong('verde'),'Cliente bravo? O.R.A.!',P('<b>Ouça</b> até o fim. <b>Resolva</b> e diga o tempo. <b>Anote</b> e avise a gerente.'))],
 qs:[fig('O cliente quer cebola docinha com bacon.',['colobus','uacari','gibao'],1,'Uacari, o da cara vermelha. A cebola é caramelizada.'),
 fig('O cliente está com muita fome.',['sagui','xfra','king'],2,'King Kong. Tudo em dobro.'),
 q('O cliente pediu X-Salada Especial. O que você fala?',['“Só isso?”','“Com bacon fica só 4 reais a mais. Quer?”','“O X-Tudo é melhor.”'],1,'Uma oferta pequena e fácil de aceitar.'),
 q('O sino tocou com a batata. Uma mesa nova acabou de sentar.',['Atendo a mesa nova primeiro','Aceno: “Boa noite, já volto!” e levo a batata','Espero o lanche ficar pronto'],1,'Quem foi visto espera feliz. E a batata chega quente.'),
 q('“Meu lanche está demorando!”',['“A cozinha está cheia.”','“Desculpe. Vou ver agora e já volto com o tempo certo.”','“Já vai sair.”'],1,'Ouviu, resolveu e deu um tempo certo.'),
 fig('Quarta-feira: qual lanche entra por mais 9,99?',['sagui','king','xtudo'],0,'O Sagui, na Quarta em Dobro.')]},

'garcom.preta':{n:'Cuide do salão e ensine',min:90,cards:[
 cartao(kong('preta'),'Faixa preta ensina',ENSINAR),
 cartao(pic(DES.gerente),'Elogie na frente. Corrija separado.',P('Acertou? Fale na hora, para todos ouvirem.')+P('Errou? Resolva com o cliente primeiro. Depois converse só com a pessoa.')+fala('Fale assim','“Você atendeu muito bem. Da próxima vez, repita o pedido antes de lançar.”')),
 cartao(pic(DES.bar),'Olhe o salão inteiro',P('A cada volta, procure três coisas:')+passos([['1','Copo vazio.','Ofereça outra bebida.'],['2','Mesa esperando.','Dê um oi e diga o tempo.'],['3','Prato vazio.','Retire e ofereça a sobremesa.']])),
 cartao(pic(DES.cozinha),'Alergia não se responde de cabeça',P('Pergunte na cozinha <b>antes</b> de lançar. Ensine isso no primeiro dia.')),
 cartao(pic(DES.caixa),'O que é seu e o que é da gerente',P('<b>Seu:</b> ouvir, pedir desculpas, trocar o pedido errado e dizer o tempo.')+P('<b>Da gerente:</b> desconto, cortesia e cliente que passou mal. Chame na hora.')),
 cartao(pic(DES.despacho),'Abra e feche pelo checklist',P('Confira item por item, até o último. Faltou algo? Avise antes de ir embora.'))],
 qs:[ensino,
 q('A pessoa nova lançou o pedido errado. O cliente está na mesa.',['Corrijo ela na frente do cliente','Resolvo com o cliente e converso com ela depois','Deixo ela resolver sozinha'],1,'Primeiro o cliente. A conversa é depois, só vocês dois.'),
 fig('A pessoa nova pergunta: “Qual é o do abacaxi?”',['gibao','dril','langur'],1,'Dril, o colorido. Tem abacaxi, rúcula e gorgonzola.'),
 q('Três mesas chamam ao mesmo tempo.',['Vou direto na que chamou mais alto','Aceno para as três e começo pela que espera há mais tempo','Espero uma delas desistir'],1,'Todas foram vistas. E a ordem é justa.'),
 q('Cliente: “Sou alérgico. Isto tem amendoim?” A pessoa nova não sabe.',['Digo que acho que não tem','Pergunto na cozinha antes de lançar','Mudo de assunto'],1,'Alergia é coisa séria. A resposta vem da cozinha.'),
 q('Um garçom está com 7 mesas. Outro está com 2.',['Cada um cuida das suas','Aviso a gerente e ajudo a dividir melhor','Pego todas para mim'],1,'O salão é de todos. Mesa bem dividida é mesa bem atendida.'),
 q('O cliente quer desconto porque o lanche demorou.',['Dou o desconto','Ouço, peço desculpas e chamo a gerente','Digo que não tem desconto'],1,'Você ouve e acalma. O desconto quem decide é a gerente.'),
 fig('Qual destes é tradicional?',['uacari','langur','xtudo'],2,'O X-Tudo é tradicional: 120 gramas e sem kongnese.'),
 q('A pessoa nova atendeu uma mesa muito bem.',['Falo na hora, na frente da equipe','Não falo nada','Conto só para a gerente'],0,'Elogio na hora faz a pessoa repetir o acerto.'),
 q('Fim da noite no salão.',['Vou embora quando a última mesa sair','Confiro o checklist até o último item e aviso o que faltou','Deixo o resto para quem abre amanhã'],1,'O fechamento de hoje é a abertura de amanhã.')]},

'chapa.verde':{n:'Chapa cheia, lanche certo',min:80,cards:[
 `<div class="duo"><div>${lanche(['carne','carne'])}<strong>120</strong>com 120</div><div>${lanche(['carne','carne','carne'])}<strong>180</strong>com 180</div></div><h2>Junte as carnes iguais</h2><p>Chegaram três comandas? Leia todas. Ponha as de 120 juntas e as de 180 juntas.</p>`,
 cartao(pic(DES.gerente),'Leia a observação duas vezes',P('“Sem ovo” é sem ovo. Leia antes de começar e antes de fechar o pão.')),
 cartao(lanche(B.king.c,'pic'),'8 minutos',P('É a meta da chapa. Ficou pronto, marque e toque o sino.')),
 cartao(pic(DES.despacho),'Avise antes de acabar',P('Restam poucos pães? Fale agora, não quando acabar.'))],
 qs:[fig('Comanda: Gibão. Toque nele.',['uacari','gibao','langur'],1,'O Gibão faz croc: tem cheddar e cebola crispy.'),
 fig('Qual destes NÃO leva kongnese?',['colobus','dril','xbac'],2,'O X-Bacon é tradicional. Só os gourmets levam kongnese.'),
 q('Chegaram três comandas juntas.',['Começo pela mais fácil','Leio as três e junto as carnes iguais','Faço uma de cada vez'],1,'Você ganha tempo e não perde a ordem.'),
 q('São 9 da noite e restam 6 pães.',['Aviso quando acabar','Aviso a gerente agora','Uso e vejo depois'],1,'Avisando cedo, dá tempo de resolver.'),
 fig('Comanda: X-Salada Frango. Toque nele.',['xfra','xchi','xsal'],0,'É o frango grelhado, sem ovo.'),
 q('Qual é a meta da chapa?',['8 minutos','15 minutos','30 minutos'],0,'Até 8 minutos.')]},

'chapa.preta':{n:'Comande a chapa e ensine',min:90,cards:[
 cartao(kong('preta'),'Faixa preta ensina',ENSINAR),
 `<h2>Ensine nesta ordem</h2><div class="duo"><div>${lanche(B.xsal.c)}<strong>120 g</strong>Primeiro o tradicional</div><div>${lanche(B.oran.c)}<strong>180 g</strong>Depois o gourmet</div></div><p>Um lanche de cada vez. Só passe para o próximo quando a pessoa acertar sozinha.</p>`,
 cartao(pic(DES.gerente),'Casa cheia: combine antes',P('Diga quem lê a comanda e quem monta.')+P('Leia em voz alta. Junte as carnes iguais.')+P('Vai passar de 8 minutos? Avise o salão <b>agora</b>, com o tempo certo.')),
 `<h2>Você cuida da segurança</h2>${linhaCard('Carne crua','longe do pronto','Espátula do cru não toca no pão.')}${linhaCard('Frango','nunca rosado','70 °C no centro. Na dúvida, abra e olhe.')}${linhaCard('Alergia','tudo limpo','Lave as mãos e use utensílio limpo.')}${linhaCard('Caiu no chão','descarte','Registre a perda e faça outro.')}`,
 cartao(pic(DES.despacho),'Abra e feche pelo checklist',P('Na abertura, chapa quente primeiro.')+P('No fechamento: limpe, registre as perdas, desligue o gás e o disjuntor.'))],
 qs:[ensino,
 {...monta('zilla',['ovo','alface','gorgonzola']),x:'Kongzilla: 3 carnes, mussarela, cheddar, provolone, bacon, cebola caramelizada e kongnese.'},
 fig('Comanda: Langur. Toque nele.',['langur','gibao','uacari'],0,'Langur, o dourado: mussarela empanada e mel.'),
 q('A pessoa nova vai pegar o pão com a espátula da carne crua.',['Paro na hora, com calma, e mostro a espátula certa','Falo com ela no fim da noite','Peço para ela só olhar'],0,'Segurança se corrige na hora, sem gritar.'),
 q('Entram cinco comandas de uma vez.',['Cada um pega uma e faz','Combino quem lê e quem monta, e junto as carnes iguais','Faço primeiro a menor'],1,'Uma pessoa lê, outra monta. Ninguém repete nem esquece.'),
 ordem('Coloque na ordem da abertura',['Ligar chapa e exaustor','Descongelar hambúrguer e salsicha','Cortar saladas e pães','Fritar e guardar o bacon','Selar os pães'],'Chapa quente primeiro. O resto entra enquanto ela aquece.'),
 q('A comanda diz: “cliente alérgico a ovo”.',['Só não coloco o ovo','Lavo as mãos, uso utensílio limpo e monto sem ovo','Tiro o ovo depois de pronto'],1,'Um pouquinho de ovo na espátula já faz mal a quem tem alergia.'),
 q('A chapa vai passar dos 8 minutos.',['Espero alguém perguntar','Aviso o salão agora, com o tempo certo','Mando sem terminar'],1,'Com o tempo certo, o garçom cuida da mesa.'),
 monta('dril',['mussarela','alface','cebola']),
 q('Fim da noite. A chapa está desligada.',['A limpeza fica para quem abre','Limpo, registro as perdas, desligo o gás e o disjuntor','Limpo só a chapa'],1,'Fechou certo, amanhã abre certo.')]},

'gerente.verde':{n:'Bata a meta com a equipe',min:80,cards:[
 cartao(pic(DES.gerente),'Três números por noite',P('Tempo do pedido, cancelamento e reclamação.')+P('Olhe <b>durante</b> a noite, enquanto dá para mudar.')),
 cartao(pic(DES.cozinha),'Ache a causa',P('Faltou gente, faltou produto ou faltou organização?')+P('É quase sempre uma dessas três.')),
 cartao(pic(DES.caixa),'Compre contando',P('Lista de compras se faz contando o estoque. De cabeça, sobra um e falta outro.')),
 cartao(pic(DES.espeteiro),'Perda anotada vira economia',P('Caiu, queimou ou venceu? Anote na hora.')+P('No fim do mês, você vê onde mexer.')),
 cartao(pic(DES.bar),'Escala começa na semana passada',P('Antes de escalar a sexta, veja como foram as últimas sextas.'))],
 qs:[q('O mesmo erro aconteceu três vezes na semana.',['Aviso no grupo e sigo','Acho a causa, combino a mudança e confiro depois','Espero parar sozinho'],1,'Causa, combinado e conferência.'),
 q('Os cancelamentos passaram da meta.',['Vejo o motivo de cada um','Espero o mês acabar','Peço mais atenção para todos'],0,'O motivo mostra o que mudar.'),
 q('A contagem mostrou menos queijo do que devia ter.',['Compro mais e sigo a noite','Conto de novo e confiro as perdas','Mudo o número no painel'],1,'Primeiro confirme a conta. Depois procure a causa.'),
 q('Você vai montar a escala de sexta.',['Repito a escala de sempre','Olho as últimas sextas e a previsão de chuva','Chamo todo mundo, para garantir'],1,'Gente certa na noite certa.'),
 q('Avaliação no Google: “A batata chegou fria.”',['Respondo e acerto o sino com cozinha e salão','Só respondo com um pedido de desculpas','Espero a próxima avaliação'],0,'Responda ao cliente e conserte por dentro.'),
 q('A noite bateu a meta de tempo.',['Não falo nada, é obrigação','Conto para a equipe e agradeço quem ajudou','Peço mais rápido amanhã'],1,'O que é reconhecido se repete.')]},

'gerente.roxa':{n:'Revisão de todos os setores',min:80,cards:[
 cartao(kong('roxa'),'Você conhece a casa inteira',P('Uma pergunta de cada setor. Quem comanda precisa saber o que cobrar e como ajudar.')),
 `<h2>Os números de cada setor</h2>${linhaCard('Chapa','até 8 min')}${linhaCard('Fritas, bar e espeto','até 15 min')}${linhaCard('Porções e petiscos','até 30 min')}${linhaCard('Pedido completo','até 30 min')}${linhaCard('Entrega na porta','até 40 min')}`],
 qs:[q('Salão: o sino tocou só com a batata.',['Espera o lanche ficar pronto','Leva a batata agora','Deixa no balcão, para não esfriar'],1,'Na mesa, a batata chega primeiro.'),
 q('Chapa: comanda com “alérgico a ovo”.',['Tira o ovo depois de pronto','Mãos lavadas e utensílio limpo','Só não coloca o ovo'],1,'Um pouquinho de ovo na espátula já faz mal.'),
 q('Cozinha: batata e petisco na mesma comanda.',['Frita os dois juntos, um em cada fritadeira','Frita a batata e depois o petisco','Frita o petisco e depois a batata'],0,'Um não espera o outro.'),
 q('Bar: quando a cerveja sai?',['Junto com o lanche','Assim que o pedido chega','Quando a batata sair'],1,'Lata, água e cerveja não esperam nada.'),
 q('Caixa: o cliente mostrou o print do Pix.',['Confere a entrada no banco ou no sistema','Aceita, porque o print basta','Pede outro print ao cliente'],0,'Print não prova pagamento.'),
 q('Caixa delivery: o que vem antes do lacre?',['Chamar o motoboy','Conferir o S.A.C.O. com a comanda','Marcar a saída no sistema'],1,'Sanduíches, acompanhamentos, copos e observações.'),
 q('Motoboy: a sacola chegou com o lacre solto.',['Fecha de novo e sai','Entrega e explica ao cliente','Devolve antes de sair'],2,'Lacre solto volta para o balcão.'),
 q('Espeto: a que horas a churrasqueira fica pronta?',['Na abertura da casa','Às 19h, quando enche','Quando sair o primeiro pedido'],0,'Quem chega cedo quer jantar cedo.')]},

'gerente.preta':{n:'Forme outros líderes',min:90,cards:[
 cartao(kong('preta'),'Líder forma líder',passos([['1','Mostre.','A pessoa vê você comandar.'],['2','Comandem juntas.','Lado a lado, uma noite inteira.'],['3','Deixe comandar.','Você só acompanha.']])),
 cartao(pic(DES.gerente),'Passe a tarefa inteira',P('Diga <b>o que</b> fazer, <b>quem</b> faz e <b>até quando</b>. Depois, confira.')),
 cartao(pic(DES.caixa),'Reunião do mês',P('Um número bom, um número ruim e uma ação.')+P('Toda ação tem dono e prazo.')),
 cartao(pic(DES.bar),'Conversa difícil é em particular',P('Conte o fato. Ouça. Faça um combinado e marque o dia de rever.')),
 cartao(pic(DES.despacho),'Pense na semana',P('Chuva, evento e promoção mudam a escala e a compra. Avise a equipe cedo.'))],
 qs:[ordem('Como preparar alguém para comandar uma noite?',['Ela me vê comandar','Comandamos juntas','Ela comanda, e eu acompanho','Conversamos sobre como foi'],'Mostre, faça junto, deixe fazer. No fim, converse.'),
 q('Deu problema na sua folga.',['Não tiro mais folga','Vejo com quem comandou o que faltou combinar','Resolvo tudo sozinha da próxima vez'],1,'A casa precisa andar também sem você.'),
 q('Você pediu a contagem do estoque para alguém.',['Digo o que contar, até que horas, e confiro','Digo que confio e não volto no assunto','Faço eu mesma, para não ter erro'],0,'O quê, quem e até quando.'),
 q('Três pessoas querem subir de faixa.',['Escolho quem está há mais tempo','Olho o que falta para cada uma e explico','Subo as três, para ninguém reclamar'],1,'A regra é igual para todos.'),
 q('Vendeu mais, mas o custo da comida subiu.',['Está ótimo, o importante é vender','Confiro porção, perda e preço de compra','Troco por produtos mais baratos'],1,'Vender mais só ajuda se sobrar.'),
 q('Uma pessoa boa está faltando toda sexta.',['Falo na frente da equipe, para servir de exemplo','Converso em particular e faço um combinado','Tiro ela da escala sem avisar'],1,'Fato, conversa e combinado.'),
 q('Quinta-feira: a previsão é chuva forte no sábado.',['Espero o sábado para decidir','Ajusto compra e escala, e aviso cedo','Fecho a casa no sábado'],1,'Avisar cedo é respeito e evita perda.'),
 q('Como termina a reunião do mês?',['Com uma ação, um dono e um prazo','Com uma lista de 20 tarefas','Com um puxão de orelha geral'],0,'Uma ação feita vale mais que vinte esquecidas.'),
 q('Chapa e salão se culpam pelos atrasos.',['Dou razão para quem falou primeiro','Junto os dois, vejo os tempos e combino','Deixo eles se resolverem'],1,'O número tira a briga da conversa.'),
 q('Alguém da equipe está pronto para a próxima faixa.',['Espero a pessoa pedir','Marco a prova prática','Deixo para o ano que vem'],1,'Líder enxerga quem está crescendo.')]}
};
for(const k in SUBIR){
 const s=SUBIR[k],[base,faixa]=k.split('.');
 SUBIR[k]={n:s.n,s:`Faixa ${faixa}, ${base==='gerente'?'liderança':TREINOS[base].n.toLowerCase()}`,faixa,min:s.min,d:TREINOS[base].d,f:[{n:s.n,d:`Faixa ${faixa}`,k:TREINOS[base].k,des:TREINOS[base].d,cards:s.cards,qs:s.qs}]};
}
const treinoDe=k=>TREINOS[k]||SUBIR[k];

// O que a pessoa mostra no turno, para quem confere marcar.
const OUTRO=['Trabalhou 3 noites no outro setor','Fez o básico de lá sem precisar de ajuda','Continuou indo bem no seu setor'];
const PRATICA={
 garcom:{verde:['Cumprimentou e ofereceu a bebida logo na chegada','Explicou tradicional e gourmet sem olhar o cardápio','Repetiu o pedido antes de lançar','Levou a batata assim que o sino tocou','Ofereceu sobremesa ao retirar os pratos'],roxa:OUTRO,
  preta:['Acompanhou uma pessoa nova por 3 noites','Resolveu uma reclamação com o O.R.A.','Cuidou da abertura do salão sem ajuda','Segurou uma sexta cheia sem reclamação']},
 chapa:{verde:['Fez 5 lanches seguidos sem nenhum erro','Fez cada um em até 8 minutos','Seguiu todas as observações da comanda','Separou o cru do pronto o tempo todo','Marcou pronto e tocou o sino'],roxa:OUTRO,
  preta:['Ensinou uma pessoa nova por 3 noites','Montou os 14 lanches sem consultar','Cuidou da abertura e do fechamento da chapa','Segurou uma sexta cheia dentro da meta']},
 gerente:{verde:['Abriu a casa com os quatro olhares por uma semana','Fez a roda de 5 minutos todas as noites da semana','Achou a causa de um atraso e resolveu na mesma noite','Fez a lista de compras contando o estoque','Corrigiu alguém em particular, com um combinado'],
  roxa:['Passou uma noite em cada setor','Cobriu uma falta sem parar a casa','Explicou o trabalho de cada setor para alguém novo'],
  preta:['Preparou uma pessoa que comandou uma noite sozinha','Ajudou 3 pessoas da equipe a chegar na faixa verde','Fez a reunião do mês com número, ação, dono e prazo','Folgou uma noite inteira sem a casa precisar ligar']}
};
// O subgerente sabe a teoria de todos os setores, mas não faz a prática deles.
const itensDaProva=(treino,alvo,lider)=>lider==='subgerente'&&alvo==='roxa'?['Explicou como cada setor trabalha, sem consultar','Cobriu uma falta sem parar a casa']:PRATICA[treino]?.[alvo]||[];

// Do primeiro dia até a gerência: [cargo, faixa, como chega, observação].
const CARREIRA=[
 ['Equipe','preta','Suba da faixa branca até a preta no seu setor.','Garçom, chapa, cozinha, bar, caixa, delivery e espeto.'],
 ['Subgerente','amarela','Ser faixa preta no seu setor e fazer o treino de todos os outros.','Só a teoria. Não precisa trabalhar na chapa nem na cozinha.'],
 ['Gerente','verde','Ser faixa verde como subgerente e trabalhar uma noite em cada setor.','Quem comanda precisa conhecer o trabalho de cada um.'],
 ['Gerente faixa preta','preta','Formar outra pessoa que saiba comandar.','É quem prepara os próximos líderes.']];

export { FX, ORDEM, DIZ, SUBIR, CARREIRA, laco, kong, treinoDe, itensDaProva };
