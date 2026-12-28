// src/lib/treinos.js
//
// Conteúdo dos treinos do Mr. Kong. Um bloco por setor: cartões, perguntas
// e desenhos. É aqui que se muda um texto ou um preço.
//
// Mudou o NÚMERO de fases ou de perguntas? Atualize também a tabela
// treino_fases no Supabase (migração 292), que é quem calcula a nota.
// O HTML dos cartões é escrito aqui dentro; nada vem de fora.
const reais=v=>'R$ '+v.toFixed(2).replace('.',',');
/* ---------- desenho do lanche em camadas ---------- */
const wav=(y,h,c)=>`<path d="M22 ${y+3}q10 -5 20 0t20 0t20 0t20 0t20 0t20 0t20 0q18 2 14 ${h-3}q-10 7 -18 0t-20 1t-20 -1t-20 1t-20 -1t-20 1t-20 -1q-14 4 -14 -${h-2}z" fill="${c}"/>`;
const rec=(y,h,c,x=24,r=6,s='')=>`<rect x="${x}" y="${y}" width="${200-2*x}" height="${h}" rx="${r}" fill="${c}"/>${s}`;
const L={
 base:[22,y=>`<path d="M24 ${y}h152v8q0 14 -16 14h-120q-16 0 -16 -14z" fill="#d98a35"/><path d="M24 ${y}h152v5h-152z" fill="#f6d79c"/>`],
 topo:[50,y=>`<path d="M22 ${y+50}q-4 -50 78 -50t78 50z" fill="#df9038"/><path d="M36 ${y+34}q8 -26 54 -28q-34 9 -42 28z" fill="#f3b766"/><path d="M22 ${y+50}h156l-1 -5h-154z" fill="#f6d79c"/>`],
 carne:[20,y=>rec(y,20,'#6b3420',20,9,`<rect x="26" y="${y+3}" width="148" height="5" rx="2" fill="#8a4a2e"/>`)],
 frango:[18,y=>rec(y,18,'#efcf98',22,9,`<path d="M42 ${y+5}l12 8M78 ${y+5}l12 8M114 ${y+5}l12 8M148 ${y+5}l12 8" stroke="#a76a35" stroke-width="4" stroke-linecap="round"/>`)],
 frangoemp:[20,y=>rec(y,20,'#dc9130',18,10,`<path d="M32 ${y+6}h7M58 ${y+13}h8M86 ${y+6}h7M112 ${y+13}h8M140 ${y+6}h7M162 ${y+12}h6" stroke="#fbd17a" stroke-width="4" stroke-linecap="round"/>`)],
 mussarela:[8,y=>`<path d="M20 ${y}h160v6l-14 10l-14 -10h-46l-12 13l-12 -13h-38l-10 8l-14 -8z" fill="#ffe9a6"/>`],
 cheddar:[8,y=>`<path d="M20 ${y}h160v6l-20 12l-18 -12h-52l-14 14l-14 -14h-42z" fill="#ff9f1c"/>`],
 provolone:[8,y=>`<path d="M20 ${y}h160v6l-26 9l-22 -9h-60l-16 10l-16 -10h-20z" fill="#f2cf7d"/>`],
 empanado:[24,y=>rec(y,24,'#e39a2f',30,10,`<path d="M42 ${y+7}h7M70 ${y+16}h8M98 ${y+7}h7M126 ${y+16}h8M150 ${y+8}h7" stroke="#ffdb8b" stroke-width="4" stroke-linecap="round"/><path d="M84 ${y+20}q6 12 14 10q10 -1 12 -10z" fill="#fff0bd"/>`)],
 gorgonzola:[10,y=>rec(y,10,'#f5efd8',22,4,`<path d="M44 ${y+4}h6M80 ${y+6}h9M118 ${y+4}h7M150 ${y+6}h6" stroke="#4d7f9c" stroke-width="4" stroke-linecap="round"/>`)],
 bacon:[11,y=>`<path d="M16 ${y+5}q14 -9 28 0t28 0t28 0t28 0t28 0t28 0" fill="none" stroke="#a3211f" stroke-width="9" stroke-linecap="round"/><path d="M18 ${y+4}q13 -8 26 0t28 0t28 0t28 0t28 0t24 0" fill="none" stroke="#f5b29b" stroke-width="2.5"/>`],
 alface:[11,y=>wav(y,11,'#5fae3b')], rucula:[11,y=>wav(y,11,'#2f7d3a')],
 tomate:[10,y=>`<rect x="28" y="${y}" width="68" height="10" rx="5" fill="#df3a2b"/><rect x="104" y="${y}" width="68" height="10" rx="5" fill="#df3a2b"/><path d="M40 ${y+5}h44M116 ${y+5}h44" stroke="#f98b74" stroke-width="2.5"/>`],
 ovo:[12,y=>`<path d="M22 ${y+12}q4 -9 40 -7q12 -10 38 -8q26 -2 36 8q38 -2 42 7z" fill="#fff"/><path d="M78 ${y+4}q22 -15 44 0z" fill="#ffb300"/>`],
 cebola:[10,y=>`<path d="M26 ${y+6}q14 -10 28 0t28 0t28 0t28 0t28 0" fill="none" stroke="#8b4a1d" stroke-width="7" stroke-linecap="round"/><path d="M30 ${y+5}q12 -8 24 0t28 0t28 0t28 0t24 0" fill="none" stroke="#d99a4e" stroke-width="2.5"/>`],
 crispy:[14,y=>`<path d="M28 ${y+12}l12 -11l10 11l14 -12l8 12l14 -11l12 11l12 -12l12 12l12 -11l10 11l14 -12l10 12" fill="none" stroke="#e0a03c" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"/>`],
 kongnese:[8,y=>`<path d="M20 ${y}h160v5q-8 12 -14 1q-10 -2 -20 1q-7 14 -15 0h-40q-8 9 -14 0h-28q-6 15 -14 0q-12 0 -15 -3z" fill="#f08a4b"/>`],
 abacaxi:[13,y=>rec(y,13,'#ffd23f',26,6,`<path d="M48 ${y+2}v9M76 ${y+2}v9M100 ${y+2}v9M124 ${y+2}v9M152 ${y+2}v9" stroke="#d99211" stroke-width="3"/>`)],
 presunto:[6,y=>rec(y,6,'#f08f94',18,3)],
 salsicha:[13,y=>[30,78,126].map(x=>`<rect x="${x}" y="${y}" width="44" height="12" rx="6" fill="#c8492c"/>`).join('')],
 mel:[6,y=>`<path d="M36 ${y}h128v4q-6 14 -12 1h-44q-6 11 -12 0h-48q-10 2 -12 -5z" fill="#f2a900"/>`]
};
const NOME={carne:'Blend de costela',frango:'Frango grelhado',frangoemp:'Frango empanado',mussarela:'Mussarela',cheddar:'Cheddar',provolone:'Provolone',empanado:'Mussarela empanada',gorgonzola:'Gorgonzola',bacon:'Bacon',alface:'Alface',rucula:'Rúcula',tomate:'Tomate',ovo:'Ovo',cebola:'Cebola caramelizada',crispy:'Cebola crispy',abacaxi:'Abacaxi grelhado',presunto:'Presunto',salsicha:'Salsicha',mel:'Mel',kongnese:'Kongnese'};
const lanche=(c,cls='')=>{let t=c.reduce((s,k)=>s+L[k][0],72),y=t+4,o='';for(const k of['base',...c,'topo']){y-=L[k][0];o+=L[k][1](y)}
 return `<svg class="${cls}" viewBox="0 0 200 ${t+14}" aria-hidden="true"><ellipse cx="100" cy="${t+6}" rx="84" ry="6" fill="#000" opacity=".16"/>${o}</svg>`};

/* ---------- cardápio (camadas de baixo para cima) ---------- */
const B={
 oran:{n:'Orangotango-de-Bornéu',g:1,p:41.99,c:['carne','mussarela','bacon','tomate','alface','kongnese'],s:'O chefe do bando: é o clássico, o completo.',i:'Blend de costela 180 g, mussarela, bacon, alface, tomate e kongnese',f:'“É o nosso clássico e um dos mais pedidos: costela, bacon, salada fresca e kongnese.”'},
 uacari:{n:'Uacari',g:1,p:41.99,c:['carne','mussarela','bacon','cebola','kongnese'],s:'O uacari tem a cara vermelha de tanto açúcar: cebola caramelizada.',i:'Blend de costela 180 g, mussarela, bacon, cebola caramelizada e kongnese',f:'“O docinho da cebola caramelizada com o bacon crocante é a melhor parte.”'},
 colobus:{n:'Colobus',g:1,p:34.99,c:['carne','mussarela','kongnese'],s:'O colobus é preto e branco. O lanche também: só carne e queijo.',i:'Blend de costela 180 g, mussarela e kongnese',f:'“Para quem quer sentir o sabor da carne, sem salada. E é o gourmet de menor preço.”'},
 langur:{n:'Langur',g:1,p:42.99,c:['carne','empanado','mel','kongnese'],s:'Existe um langur dourado. Dourado como o queijo empanado com mel.',i:'Blend de costela 180 g, mussarela empanada, mel e kongnese',f:'“O queijo vem empanado: crocante por fora, cremoso por dentro, com um toque de mel.”'},
 gibao:{n:'Gibão',g:1,p:53.99,c:['carne','mussarela','cheddar','bacon','crispy','kongnese'],s:'O gibão é o macaco barulhento. Esse faz croc: cebola crispy.',i:'Blend de costela 180 g, mussarela, cheddar, bacon, cebola crispy e kongnese',f:'“Dois queijos, bacon e cebola crispy. É o mais crocante da casa.”'},
 dril:{n:'Dril',g:1,p:57.99,c:['carne','gorgonzola','bacon','abacaxi','rucula','kongnese'],s:'O dril é o macaco colorido. O lanche também: abacaxi, rúcula e gorgonzola.',i:'Blend de costela 180 g, gorgonzola, bacon, rúcula, abacaxi grelhado e kongnese',f:'“Para quem gosta de coisa diferente: abacaxi grelhado com gorgonzola e bacon.”'},
 king:{n:'King Kong',g:1,p:54.99,c:['carne','mussarela','bacon','carne','mussarela','bacon','kongnese'],s:'É o rei: tudo em dobro.',i:'2 blends de costela 180 g, 2 mussarelas, bacon em dobro e kongnese',f:'“São dois hambúrgueres de 180 gramas. Carne, queijo e bacon, tudo em dobro.”'},
 zilla:{n:'Kongzilla',g:1,p:69.99,c:['carne','mussarela','bacon','carne','cheddar','provolone','bacon','carne','mussarela','cheddar','bacon','cebola','kongnese'],s:'O monstro: tudo em triplo e três tipos de queijo.',i:'3 blends de costela 180 g, mussarela e cheddar em dobro, provolone, bacon em triplo, cebola caramelizada e kongnese',f:'“É o maior da casa: três hambúrgueres. Dá para encarar ou dividir.”'},
 sagui:{n:'Sagui-Pigmeu',g:0,p:29.99,c:['carne','mussarela'],s:'O menor macaco do mundo, o lanche mais simples: carne e queijo.',i:'Blend de costela 120 g e mussarela'},
 xsal:{n:'X-Salada Especial',g:0,p:37.99,c:['carne','mussarela','ovo','tomate','alface'],i:'Blend de costela 120 g, mussarela, ovo, alface e tomate'},
 xbac:{n:'X-Bacon Especial',g:0,p:41.99,c:['carne','mussarela','bacon','ovo','tomate','alface'],i:'Blend de costela 120 g, mussarela, bacon, ovo, alface e tomate'},
 xtudo:{n:'X-Tudo',g:0,p:47.99,c:['carne','mussarela','presunto','salsicha','bacon','ovo','tomate','alface'],i:'Blend de costela 120 g, mussarela, bacon, presunto, ovo, alface, tomate e salsicha'},
 xfra:{n:'X-Salada Frango',g:0,p:28.99,c:['frango','mussarela','tomate','alface'],i:'Frango grelhado 120 g, mussarela, alface e tomate'},
 xchi:{n:'X-Chicken',g:0,p:34.99,c:['frangoemp','mussarela','ovo','tomate','alface'],i:'Frango empanado 120 g, mussarela, ovo, alface e tomate'}
};
const linhaCard=(n,p,d='')=>`<div class="row"><b>${n}</b><span>${p}</span>${d?`<small>${d}</small>`:''}</div>`;
const bicho=k=>`${lanche(B[k].c,'pic')}<h2>${B[k].n}</h2><p class="seg">${B[k].s}</p><ul class="ing">${B[k].i.replace(/ e (kongnese)$/,', $1').split(', ').map(x=>`<li>${x[0].toUpperCase()+x.slice(1)}</li>`).join('')}</ul><div class="fala"><small>Fale assim</small>${B[k].f}</div>`;
const PROMO={2:['Terça','Na compra de 2 hambúrgueres, a batata média sai por conta da casa.'],3:['Quarta em dobro do Sagui','Qualquer sanduíche + R$ 9,99 leva um Sagui.'],4:['Quinta','Hambúrguer + batata média ganha um refri lata.'],5:['Sexta','3 hambúrgueres ganham uma batata grande.']};
const q=(p,o,w,x)=>({t:'quiz',p,o,w,x}), lado=k=>({t:'lado',k,h:B[k].n,l:['Tradicional','Gourmet'],w:B[k].g,x:B[k].g?`${B[k].n} é gourmet: 180 g por hambúrguer e kongnese.`:`${B[k].n} é tradicional: 120 g, sem kongnese.`}), monta=(k,ex,n,c)=>({t:'monta',h:n||B[k].n,c:c||B[k].c,ex,x:c?'':`${B[k].n}: ${B[k].i}.`}),
 ordem=(p,l,x)=>({t:'ordem',p,l,x}), escolhe=(p,certo,ex,x)=>({t:'escolhe',p,certo,ex,x}), sep=(h,l,w,x)=>({t:'lado',h,l,w,x}), cena=(c,o,w,x)=>({t:'mesa',c,o,w,x});

/* ---------- fases ---------- */
const GARCOM=[
{n:'O jeito Kong de atender',d:'A palavra que não deixa esquecer',k:['carne','mussarela'],cards:[
 `<h2>Quatro letras e um final feliz</h2><p>Em toda mesa, siga a palavra da casa.</p>
 <div class="letra"><i>K</i><p><b>Kumprimente.</b> Olho no olho, sorriso e seu nome. Com K mesmo, para não esquecer.</p></div>
 <div class="letra"><i>O</i><p><b>Ofereça a bebida.</b> Ela sai primeiro. Ninguém espera de copo vazio.</p></div>
 <div class="letra"><i>N</i><p><b>Narre a casa.</b> Conte as duas linhas de lanche e sugira um.</p></div>
 <div class="letra"><i>G</i><p><b>Garanta o pedido.</b> Repita tudo em voz alta antes de lançar.</p></div>
 <div class="letra"><i>!</i><p><b>Final feliz.</b> Sobremesa e um convite para avaliar no Google.</p></div>`,
 `<h2>Apresente a casa em 20 segundos</h2><p>Leia em voz alta duas vezes. Depois, fale do seu jeito.</p><div class="fala"><small>Fale assim</small>“Boa noite! Bem-vindos ao Mr. Kong, eu sou o(a) … e vou cuidar de vocês. Aqui quase todo lanche tem nome de macaco. Temos a linha tradicional e a gourmet, mais petiscos, açaí, milkshake e sorvete. Já trago uma bebida gelada enquanto vocês escolhem?”</div>`,
 `<h2>Pergunte com duas opções</h2><p>“Mais alguma coisa?” pede um “não”. Duas opções ajudam o cliente a escolher.</p><div class="fala"><small>Em vez de “quer beber algo?”</small>“Prefere um suco de laranja ou uma Coca bem gelada?”</div><div class="fala"><small>Em vez de “quer sobremesa?”</small>“Para fechar: sundae de Nutella ou churros de doce de leite?”</div><p style="margin-top:14px">Ofereça uma vez, com simpatia. Se o cliente disser não, sorria e siga.</p>`],
 qs:[q('O que vem logo depois de cumprimentar a mesa?',['Oferecer a bebida','Trazer a conta','Oferecer a sobremesa'],0,'K de Kumprimentar, O de Oferecer a bebida.'),
 q('Qual pergunta vende mais e ajuda o cliente?',['“Vai querer batata?”','“Fritas com cheddar ou com bacon para a mesa?”','“Só isso mesmo?”'],1,'Com duas opções na mesa, o cliente escolhe entre elas.'),
 q('Para que serve o G de KONG?',['Gorjeta','Garantir o pedido, repetindo em voz alta','Guardar o cardápio'],1,'Repetir leva dez segundos. Pedido errado custa um lanche e a paciência do cliente.'),
 q('O cliente não quis a batata. E agora?',['Insistir até ele aceitar','Fechar a cara','Sorrir, confirmar o pedido e seguir'],2,'Uma oferta é atenção. Insistir incomoda.')]},

{n:'Tradicional ou gourmet?',d:'A pergunta que todo cliente faz',k:['carne','mussarela','ovo','tomate','alface'],cards:[
 `<h2>Dois números e um molho</h2><div class="duo"><div>${lanche(B.xsal.c)}<strong>120 g</strong>Tradicional<br>Sem kongnese</div><div>${lanche(B.oran.c)}<strong>180 g</strong>Gourmet<br>Com kongnese</div></div><p>O <b>tradicional</b> é o X que todo mundo conhece, de carne ou de frango. O <b>gourmet</b> tem hambúrguer maior, combinações diferentes e o molho da casa.</p><p>O que não muda: pão brioche nos dois e blend de costela em todos os de carne.</p><div class="fala"><small>Fale assim</small>“O tradicional é aquele X clássico, com 120 gramas. O gourmet tem 180 gramas de costela e o nosso molho kongnese. Está com fome ou com muita fome?”</div>`,
 `${lanche(['carne','kongnese'],'pic')}<h2>Kongnese</h2><p>É a maionese de bacon da casa, com um leve ardido de pimenta. Vai em <b>todos os gourmets</b>.</p><p>Avise sempre que tem <b>bacon</b> e <b>pimenta</b>. Quem não come porco ou não gosta de ardido pode pedir sem o molho.</p><p><b>Alergia ou restrição?</b> Nunca responda de cabeça. Pergunte na cozinha antes de lançar.</p>`,
 `<h2>A escada do X</h2><p>Cada degrau ganha alguma coisa.</p>
 ${linhaCard('Sagui-Pigmeu','R$ 29,99','Carne e queijo. O menor macaco do mundo.')}${linhaCard('X-Salada Especial','R$ 37,99','Sagui + ovo, alface e tomate')}${linhaCard('X-Bacon Especial','R$ 41,99','X-Salada + bacon')}${linhaCard('X-Tudo','R$ 47,99','X-Bacon + presunto e salsicha')}
 <h3 style="font-size:22px;margin:16px 0 4px">Os dois de frango</h3>${linhaCard('X-Salada Frango','R$ 28,99','Frango grelhado, sem ovo. O mais leve.')}${linhaCard('X-Chicken','R$ 34,99','Frango empanado, com ovo. O crocante.')}`],
 qs:[lado('xbac'),lado('uacari'),lado('sagui'),lado('colobus'),lado('xtudo'),lado('gibao'),
 q('“Qual a diferença entre as linhas?” Qual resposta é a melhor?',['“O gourmet é mais caro.”','“O tradicional tem 120 g e o gourmet tem 180 g de costela, com o molho kongnese.”','“O gourmet tem pão brioche e o tradicional não.”'],1,'Todos têm pão brioche. O que muda é o peso, a combinação e o molho.'),
 q('O cliente não come carne de porco e pediu um Colobus. O que você avisa?',['Nada, o Colobus não tem bacon','Que o molho kongnese leva bacon','Que o pão tem bacon'],1,'O Colobus não tem fatia de bacon, mas a kongnese é maionese de bacon.'),
 q('“Quero um frango bem levinho.”',['X-Chicken','X-Salada Frango','X-Tudo'],1,'O X-Salada Frango é grelhado. O X-Chicken é empanado.')]},

{n:'Quem é quem na selva',d:'Os oito gourmets e seus segredos',k:['carne','mussarela','bacon','tomate','alface','kongnese'],cards:['oran','uacari','colobus','langur','gibao','dril','king','zilla'].map(bicho),
 qs:[q('Sou preto e branco: só carne, queijo e kongnese.',['Gibão','Colobus','Dril'],1,'Colobus, o macaco preto e branco.'),
 q('Faço croc! Tenho cebola crispy.',['Gibão','Uacari','Orangotango'],0,'Gibão, o barulhento. No Uacari a cebola é caramelizada.'),
 monta('uacari',['alface','ovo','abacaxi']),
 q('“Quero algo diferente, com fruta.”',['King Kong','Langur','Dril'],2,'Dril, o colorido: abacaxi grelhado, gorgonzola e rúcula.'),
 q('“Adoro queijo. Tem algum com queijo crocante?”',['Langur','Colobus','X-Salada Especial'],0,'Langur, o dourado: mussarela empanada com mel.'),
 monta('oran',['cebola','ovo','cheddar']),
 q('Qual tem dois hambúrgueres de 180 g?',['Kongzilla','King Kong','Orangotango'],1,'O King Kong é dobro. O Kongzilla é triplo.'),
 monta('dril',['mussarela','alface','cebola'])]},

{n:'Batata, bebida e sobremesa',d:'O que deixa a mesa completa',k:['carne','cheddar','bacon'],cards:[
 `<h2>A frase dos R$ 14,99</h2><p>Qualquer lanche vira combo com fritas de 150 g + bebida por <b>R$ 14,99</b>.</p><p>A bebida pode ser refri lata, água, suco de laranja ou limão de 300 ml, ou milkshake de 300 ml.</p><p>Separado, fritas e refri dão R$ 19,98. O cliente economiza R$ 4,99.</p><div class="fala"><small>Fale assim</small>“Por mais 14,99 eu coloco fritas e bebida. Pode até ser um milkshake!”</div>`,
 `<h2>Para a mesa dividir</h2>${linhaCard('Fritas média, 400 g','R$ 29,99','Peça com cheddar (+ R$ 1,99) ou bacon (+ R$ 5,99)')}${linhaCard('Fritas com bacon e cheddar, 600 g','R$ 69,99')}${linhaCard('Torresminho pururuca','R$ 14,99','Bom para começar a noite')}${linhaCard('Frango à passarinho','R$ 44,99')}${linhaCard('Disquinho ou bolinho de costela','R$ 49,99')}<p style="margin-top:12px">Os petiscos servem de 2 a 3 pessoas. Ofereça <b>junto com a bebida</b>, enquanto a mesa escolhe o lanche.</p><p><b>Regra da casa:</b> a batata chega sempre antes do lanche. Tocou o sino, leve na hora.</p><div class="fala"><small>Molhos dos petiscos</small>Kongnese, tártaro da casa, cremoso de pimenta, geleia de abacaxi ou de maracujá com pimenta.</div>`,
 `<h2>Espetinho nunca sai sozinho</h2>${linhaCard('Espetinho com mandioca','a partir de R$ 14,99','Coxão mole, cupim, frango com bacon e outros. Fraldinha: R$ 18,99')}${linhaCard('Jantinha completa','+ R$ 9,99','Arroz, feijão tropeiro, mandioca e vinagrete')}${linhaCard('Jantinha com fritas','+ R$ 13,99','Fritas no lugar da mandioca')}<p style="margin-top:12px">Antes de oferecer, confirme no balcão quais espetos tem na noite.</p>`,
 `<h2>Bebida certa</h2>${linhaCard('Suco natural 500 ml','R$ 14,99','Laranja, limão ou morango. Pergunte: gelo? açúcar?')}${linhaCard('Balde com 5 Heineken ou 5 Sol','R$ 49,99','Avulsa custa R$ 10,99. No balde, a mesa economiza R$ 4,96.')}${linhaCard('Balde com 5 Stella Gold','R$ 59,99')}${linhaCard('Chopp Astúria até as 22h, de terça a sexta','R$ 9,99')}<p style="margin-top:12px"><b>Álcool só para maiores de 18.</b> Quem confere é você, na mesa, antes de lançar. Na dúvida, peça o documento com educação.</p><p><b>Cliente que bebeu demais:</b> ofereça água, com calma, e avise a gerente. Sem discutir.</p>`,
 `<h2>Sobremesa pelo desejo</h2>${linhaCard('Quer algo para dividir?','R$ 16,99','Sundae Nutella: o copo todo com Nutella por dentro')}${linhaCard('Quer algo quente?','R$ 14,99','Churros de doce de leite. De Nutella: R$ 16,99')}${linhaCard('Quer só um docinho?','R$ 9,99','Cascão de baunilha, chocolate ou misto. Com Nutella: R$ 12,99')}${linhaCard('Quer crocante?','R$ 14,99','Sundae Nut, com calda e castanha de caju')}${linhaCard('Tem criança na mesa?','R$ 14,99','Sundae Colors, com calda e confete')}${linhaCard('Quer beber a sobremesa?','de R$ 14,99 a R$ 19,99','Milkshake de 300 ou 500 ml, ou creme de morango por R$ 15,99')}${linhaCard('Quer açaí?','R$ 20,99 ou R$ 29,99','Açaí puro batido, de 300 ou 500 ml, com até 3 acompanhamentos')}<div class="fala"><small>A hora certa</small>Ofereça ao retirar os pratos, antes de falar em conta.</div>`,
 `<h2>Todo dia tem um motivo</h2>${Object.values(PROMO).map(p=>`<div class="row" style="grid-template-columns:1fr"><b>${p[0]}</b><small>${p[1]}</small></div>`).join('')}<p style="margin-top:12px">Sábado e domingo não têm promoção de lanche. Use a frase dos R$ 14,99.</p>`],
 qs:[q('O cliente pediu um X-Bacon. Qual a melhor frase?',['“Só o lanche?”','“Por mais 14,99 eu coloco fritas e bebida. Pode ser?”','“A batata é à parte.”'],1,'Funciona com qualquer lanche, todos os dias.'),
 q('Um cliente que já bebeu bastante pede mais um chopp. O que você faz?',['Lanço o pedido','Ofereço água, com calma, e aviso a gerente','Explico na frente da mesa que ele bebeu demais'],1,'Sem discutir e sem expor o cliente. A gerente decide com você.'),
 q('Um rapaz que parece ter 16 anos pede um chopp. O que você faz?',['Peço o documento com educação, antes de lançar','Pergunto a idade dele','Lanço e peço para o bar conferir'],0,'“Você me mostra seu documento, por favor? É regra da casa.” Quem confere é o garçom, na mesa. Sem documento, ofereça suco ou refri.'),
 q('Quatro amigos pediram quatro Heineken. O que você sugere?',['O balde com 5 por R$ 49,99','Quatro copos','Nada'],0,'O balde sai mais barato por garrafa e ainda leva uma a mais.'),
 q('Quarta-feira, o cliente pediu um sanduíche. Qual a promoção?',['Refri grátis','Batata grande grátis','Um Sagui por mais R$ 9,99'],2,'Quarta em dobro do Sagui.'),
 q('Cliente com alergia a castanha quer sobremesa. O que fazer?',['Sugerir o Sundae Nut','Dizer que nenhuma tem castanha','Perguntar na cozinha antes de indicar'],2,'O Nut leva castanha de caju e a Nutella leva avelã. Alergia se confirma na cozinha.')]},

{n:'Mesa ao vivo',vivo:'conta',d:'Um casal acabou de sentar. É com você.',k:['carne','mussarela','bacon','carne','mussarela','bacon','kongnese'],cards:[`${lanche(B.king.c,'pic')}<h2>Sábado, 21h, mesa 7</h2><p>Camila e Rafael estão no Mr. Kong pela primeira vez.</p><p>Escolha o que você diria. Boas respostas deixam a mesa feliz e a conta cresce no alto da tela.</p>`],
 qs:[
 {t:'mesa',c:'O casal senta e olha em volta, meio perdido.',o:['“Já sabem o que vão pedir?”','“Boa noite! Bem-vindos ao Mr. Kong. Eu vou cuidar de vocês. Para começar, um suco natural ou uma cerveja gelada?”','Deixo o cardápio e volto depois.'],w:1,v:25.98,x:'Kumprimentou e Ofereceu a bebida. Saíram um suco de laranja de 500 ml e uma Heineken.'},
 {t:'mesa',c:'Camila: “Qual a diferença do tradicional para o gourmet?”',o:['“O tradicional é o X clássico, com 120 g. O gourmet tem 180 g de costela e o nosso molho kongnese, de bacon.”','“O gourmet é melhor.”','“Está tudo escrito no cardápio.”'],w:0,v:0,x:'Dois números e um molho. Simples e fácil de escolher.'},
 {t:'mesa',c:'Camila: “Eu gosto daquele docinho com salgado.”',o:['“Então vai de X-Tudo.”','“Todos são bons.”','“Você vai gostar do Uacari: bacon crocante com cebola caramelizada.”'],w:2,v:41.99,x:'Uacari, o da cara vermelha. O Langur, com mel, também serviria.'},
 {t:'mesa',c:'Rafael: “Eu estou morrendo de fome.”',o:['“O King Kong! Dois hambúrgueres de 180 g, com queijo e bacon em dobro.”','“O Sagui é bem gostoso.”','“O X-Salada Frango é levinho.”'],w:0,v:54.99,x:'Muita fome pede o rei: tudo em dobro.'},
 {t:'mesa',c:'Os lanches estão escolhidos. O casal já tem bebida.',o:['“Só isso?”','“Uma fritas média para vocês dividirem? Com cheddar ou com bacon?”','“Vou lançar, tá?”'],w:1,v:29.99,x:'São 400 g, tamanho bom para dividir. A pergunta já veio com duas opções.'},
 {t:'mesa',c:'Hora de lançar o pedido.',o:['Lanço rápido para não demorar.','“Um Uacari, um King Kong e uma fritas média. A carne ao ponto ou bem passada? Quer tirar algum ingrediente?”','“Qualquer coisa vocês me chamam.”'],w:1,v:0,x:'Garantiu o pedido: repetiu, perguntou o ponto e o que tirar. Lanche certo de primeira.'},
 {t:'mesa',c:'Os pratos estão vazios. Você vai retirar.',o:['“Posso trazer a conta?”','“Mais alguma coisa?”','“Para fechar: um Sundae Nutella com duas colheres ou um churros de doce de leite?”'],w:2,v:16.99,x:'Duas colheres: dividir a sobremesa facilita o sim.'},
 {t:'mesa',c:'Rafael: “Nossa, estava muito bom!”',o:['“Que bom! Se puder contar isso numa avaliação no Google, ajuda muito a gente. Voltem sempre!”','“Obrigado, tchau.”','“Que bom, vou avisar a cozinha.”'],w:0,v:0,x:'Peça na hora do elogio, sem oferecer nada em troca. O Google não permite trocar avaliação por brinde.'}]}
];

const COLA=[['Linha gourmet, 180 g',Object.values(B).filter(b=>b.g).map(b=>[b.n,reais(b.p),b.i])],['Linha tradicional, 120 g',Object.values(B).filter(b=>!b.g).map(b=>[b.n,reais(b.p),b.i])],
['Combo e batatas',[['Fritas 150 g + bebida','R$ 14,99','Refri lata, água, suco de laranja ou limão 300 ml, ou milkshake 300 ml'],['Fritas pequena, 150 g','R$ 12,99'],['Fritas média, 400 g','R$ 29,99'],['Fritas grande, 600 g','R$ 49,99'],['Fritas 600 g recheada','R$ 69,99','Bacon e cheddar, bacon e catupiry, mussarela, ou mussarela e bacon']]],
['Petiscos, 2 a 3 pessoas',[['Torresminho pururuca','R$ 14,99'],['Frango à passarinho','R$ 44,99'],['Disquinho de costela com cheddar e bacon','R$ 49,99'],['Bolinho de costela com queijo','R$ 49,99'],['Isca de frango empanada','R$ 49,99'],['Pastelzinho de carne com queijo','R$ 49,99'],['Quibe com requeijão','R$ 49,99'],['Pastelzinho de camarão','R$ 54,99'],['Palitinho mineiro','R$ 54,99'],['Panceta com mandioca frita','R$ 71,99'],['Camafeu de camarão','R$ 79,99']]],
['Chapa e espetinho',[['Filé com fritas ou mandioca','R$ 109,99','360 g de filé acebolado + 400 g de acompanhamento'],['Picanha acebolada média','R$ 119,99','400 g de picanha + 400 g de fritas'],['Filé acebolado','R$ 125,99','480 g de filé com tomate'],['Picanha acebolada grande','R$ 179,99','600 g de picanha + 400 g de fritas'],['Espetinho com mandioca','desde R$ 14,99','Jantinha completa + R$ 9,99. Com fritas + R$ 13,99. Confirme os sabores da noite.']]],
['Sobremesas',[['Cascão','R$ 9,99','Baunilha, chocolate ou misto. Com Nutella: R$ 12,99'],['Sundae Colors','R$ 14,99','Calda e confete'],['Sundae Nut','R$ 14,99','Calda e castanha de caju'],['Sundae Nutella','R$ 16,99','Copo com Nutella por dentro e granulado'],['Churros de doce de leite','R$ 14,99'],['Churros de Nutella','R$ 16,99'],['Creme de morango 355 ml','R$ 15,99'],['Milkshake 300 ml','R$ 14,99','Ovomaltine + R$ 2,99. Nutella + R$ 5,99'],['Milkshake 500 ml','R$ 19,99','Chocolate, baunilha, morango ou paçoca'],['Açaí 300 ml','R$ 20,99','Até 3 acompanhamentos'],['Açaí 500 ml','R$ 29,99','Até 3 acompanhamentos']]],
['Bebidas',[['Refrigerante lata','R$ 6,99'],['Coca-Cola LS 1 litro','R$ 12,00','Normal ou zero'],['Água 500 ml','R$ 4,99','Com ou sem gás'],['Suco de laranja 300 ml','R$ 11,99','500 ml: R$ 14,99'],['Suco de limão 300 ml','R$ 12,99','500 ml: R$ 14,99'],['Suco de morango 500 ml','R$ 14,99'],['Heineken ou Sol 330 ml','R$ 10,99','Balde com 5: R$ 49,99'],['Stella Gold','R$ 12,99','Balde com 5: R$ 59,99'],['Chopp Astúria até 22h, terça a sexta','R$ 9,99'],['Energético','R$ 16,99'],['Copo especial','R$ 1,99']]]];

/* ---------- atalhos dos cartões ---------- */
const passos=l=>l.map(([a,b,c])=>`<div class="letra"><i>${a}</i><p><b>${b}</b> ${c}</p></div>`).join('');
const fala=(a,b)=>`<div class="fala"><small>${a}</small>${b}</div>`;
const VIVO=(n,d,k,intro,qs)=>({n,d,k,vivo:'felizes',cards:[intro],qs});

/* ================= CHAPEIRO ================= */
const CHAPA=[
{n:'Chapa pronta antes da fome',d:'A abertura que salva a noite',k:['carne'],cards:[
 `<h2>Seis passos antes da primeira comanda</h2>${passos([['1','Ligue.','Chapa e exaustor. Confira a temperatura.'],['2','Descongele.','Tire hambúrguer e salsicha do freezer. O lugar de descongelar é a geladeira, nunca a bancada.'],['3','Corte.','Saladas e pães.'],['4','Bacon.','Frite e guarde aquecido na chapa.'],['5','Pães.','Sele antes de montar.'],['6','Confira.','Carnes, pães, molhos e validade.']])}`,
 `<h2>Cru de um lado, pronto do outro</h2><p>Carne crua tem utensílio e lugar próprios. O que tocou no cru não toca no pão nem na salada.</p><p><b>Lave as mãos</b> ao chegar, ao trocar de tarefa e sempre depois de mexer em carne crua, lixo ou celular.</p><p><b>EPI é parte do uniforme.</b> Se faltar, avise a gerente antes de começar.</p>${fala('Combine no início','“Cebola caramelizada, gorgonzola e queijo do Langur: quem produz hoje, chapa ou cozinha?”')}`],
 qs:[ordem('Coloque na ordem da abertura',['Ligar chapa e exaustor','Descongelar hambúrguer e salsicha','Cortar saladas e pães','Fritar e guardar o bacon','Selar os pães'],'Chapa quente primeiro. O resto entra enquanto ela aquece.'),
 q('Onde se descongela o hambúrguer?',['Na bancada','Na geladeira','Perto da chapa'],1,'Fora da geladeira, a parte de fora esquenta e as bactérias crescem.'),
 q('Você virou carne crua com a espátula. E agora?',['Uso a mesma no pão','Passo um pano','Troco ou lavo antes de tocar no lanche pronto'],2,'Cru de um lado, pronto do outro.'),
 q('O pote de molho está sem data de validade. O que fazer?',['Usar, parece bom','Separar e avisar a gerente','Misturar com o novo'],1,'Sem data, ninguém sabe se ainda serve.')]},
{n:'Monte de olhos fechados',d:'14 lanches, duas regras',k:['carne','mussarela','bacon','tomate','alface','kongnese'],cards:[
 `<h2>Dois pesos</h2><div class="duo"><div>${lanche(B.xsal.c)}<strong>120 g</strong>Tradicional<br>Sem kongnese</div><div>${lanche(B.oran.c)}<strong>180 g</strong>Gourmet<br>Com kongnese</div></div><p>Pegou o peso errado, errou o lanche. O pão é brioche em todos.</p><p><b>Frango grelhado</b> é X-Salada Frango. <b>Frango empanado</b> é X-Chicken.</p>`,
 `<h2>A escada do X</h2>${linhaCard('Sagui-Pigmeu','120 g','Carne e mussarela')}${linhaCard('X-Salada Especial','120 g','Sagui + ovo, alface e tomate')}${linhaCard('X-Bacon Especial','120 g','X-Salada + bacon')}${linhaCard('X-Tudo','120 g','X-Bacon + presunto e salsicha')}${linhaCard('X-Salada Frango','120 g','Frango grelhado, mussarela, alface e tomate. Sem ovo.')}${linhaCard('X-Chicken','120 g','Frango empanado, mussarela, ovo, alface e tomate')}`,
 `<h2>O segredo de cada macaco</h2>${linhaCard('Colobus','simples','Carne, mussarela e kongnese')}${linhaCard('Orangotango','clássico','Mussarela, bacon, alface e tomate')}${linhaCard('Uacari','docinho','Mussarela, bacon e cebola caramelizada')}${linhaCard('Gibão','faz croc','Mussarela, cheddar, bacon e cebola crispy')}${linhaCard('Langur','dourado','Mussarela empanada e mel')}${linhaCard('Dril','colorido','Gorgonzola, bacon, rúcula e abacaxi')}${linhaCard('King Kong','dobro','2 carnes, 2 mussarelas e bacon em dobro')}${linhaCard('Kongzilla','triplo','3 carnes, 2 mussarelas, 2 cheddar, provolone, bacon triplo e cebola caramelizada')}<p style="margin-top:10px">Todos levam kongnese.</p>`],
 qs:[monta('oran',['ovo','cheddar','cebola']),monta('xtudo',['kongnese','cheddar','rucula']),sep('X-Bacon Especial',['120 g','180 g'],0,'É tradicional: 120 g.'),sep('Uacari',['120 g','180 g'],1,'É gourmet: 180 g.'),monta('gibao',['cebola','alface','ovo']),
 {...monta('xbac',['ovo','kongnese','presunto'],'X-Bacon Especial SEM OVO',['carne','mussarela','bacon','tomate','alface']),x:'A observação manda: sai o ovo e o resto continua igual.'},monta('langur',['mussarela','bacon','cebola'])]},
{n:'Comanda, ponto e sino',d:'Lanche certo em até 8 minutos',k:['frango','mussarela'],cards:[
 `<h2>Leia a comanda em quatro olhadas</h2>${passos([['1','Lanche.','Qual é e quantos são.'],['2','Ponto.','Ao ponto ou bem passado.'],['3','Observação.','“Sem ovo”, “sem kongnese”, “partido ao meio”.'],['4','Mesa ou viagem.','Muda a embalagem.']])}<p style="margin-top:10px">Pedido errado é o maior gargalo da casa. Leia de novo antes de fechar o pão.</p>`,
 `<h2>8 minutos</h2><p>É a meta da chapa, do pedido até o lanche pronto.</p><p>Monte a mesa <b>inteira</b> junto: quatro amigos querem comer ao mesmo tempo.</p><p>Ficou pronto? <b>Marque pronto e toque o sino.</b> Lanche parado esfria e murcha.</p>`,
 `<h2>Frango nunca sai rosado</h2><p>Ele precisa chegar a <b>70 °C no centro</b>. Na dúvida, abra e olhe na parte mais grossa.</p><p>O empanado é feito com <b>ovo, nunca com água</b>. Com água, a casquinha solta.</p><p>Faltou um ingrediente? Pare e avise. Nunca troque por conta própria: pode haver alergia.</p>`],
 qs:[q('Chegou “Orangotango, sem kongnese, viagem”. O que muda?',['Só a embalagem','Sai o molho e muda a embalagem','Vira X-Salada'],1,'Leia as quatro partes: lanche, ponto, observação e viagem.'),
 q('Qual a meta de tempo da chapa?',['8 minutos','15 minutos','30 minutos'],0,'O pedido inteiro tem até 30 minutos. A chapa tem 8.'),
 q('Como se empana o frango?',['Com água','Com ovo','Com óleo'],1,'Sempre com ovo.'),
 q('A mesa pediu quatro lanches. O melhor é:',['Mandar um por um','Terminar os quatro juntos','Fazer primeiro o mais fácil e entregar'],1,'A mesa come junta.'),
 q('Acabou o gorgonzola e chegou um Dril.',['Uso mussarela no lugar','Aviso o garçom para falar com o cliente','Mando sem queijo'],1,'Quem decide a troca é o cliente.')]},
VIVO('Sexta, 21h30','A chapa cheia e a comanda não para',['carne','mussarela','bacon','carne','mussarela','bacon','kongnese'],`${lanche(B.king.c,'pic')}<h2>Promoção de sexta</h2><p>Três hambúrgueres ganham batata grande. A chapa está cheia.</p><p>Decida rápido. Cada boa decisão deixa um cliente feliz.</p>`,[
 cena('Entram três comandas de uma vez.',['Começo pela mais fácil','Leio as três e junto as carnes de 180 g e de 120 g','Espero o garçom explicar'],1,'Juntar o que é igual ganha tempo sem perder a ordem.'),
 cena('Garçom: “A mesa 4 pediu X-Salada sem ovo.” O ovo já está na chapa.',['Monto sem o ovo','Ponho o ovo, já está pronto','Pergunto para a chapa ao lado'],0,'Pode ser gosto ou alergia. Sem ovo é sem ovo.'),
 cena('Um hambúrguer caiu no chão.',['Volta para a chapa, o calor mata','Descarto, registro a perda e faço outro','Limpo e coloco de volta'],1,'Caiu, descarta. O registro mostra para onde foi o estoque.'),
 cena('O lanche ficou pronto e o garçom não apareceu.',['Espero ele voltar','Marco pronto e toco o sino','Coloco na lateral da chapa'],1,'O sino avisa o salão. A marcação mostra o tempo certo.'),
 cena('Você corta um X-Chicken e o frango está rosado por dentro.',['Mando assim, está quente','Volto ao calor até cozinhar por inteiro','Devolvo para o garçom'],1,'Frango só sai cozido por inteiro.'),
 cena('Fim da noite. A chapa está desligada.',['Vou embora','Deixo a limpeza para amanhã','Limpo, registro as perdas, desligo o gás e o disjuntor'],2,'O fechamento de hoje é a abertura de amanhã.')])];

/* ================= COZINHEIRO ================= */
const COZINHA=[
{n:'Produção do dia',d:'O que precisa estar pronto às 17h',k:['cebola'],cards:[
 `<h2>Tudo começa antes do cliente</h2>${linhaCard('Kongnese','8 lanches','Vai em todos os gourmets. Sem ela, a linha para.')}${linhaCard('Cebola caramelizada','Uacari e Kongzilla')}${linhaCard('Cebola crispy','Gibão')}${linhaCard('Queijo empanado','Langur')}${linhaCard('Gorgonzola moldado','Dril')}${linhaCard('Frango empanado','X-Chicken')}${fala('Combine no início','“Cebola caramelizada, gorgonzola e queijo do Langur: quem produz hoje, cozinha ou chapa?”')}`,
 `<h2>Empanar é com ovo</h2><p>Frango e queijo passam no <b>ovo, nunca na água</b>. O ovo cola a farinha. A água solta a casquinha na fritura.</p>${passos([['1','Farinha.','Seca a superfície.'],['2','Ovo.','É a cola.'],['3','Farinha de empanar.','Aperte para fixar.']])}<p style="margin-top:10px">Ovo cru contamina: lave as mãos e a bancada depois.</p>`],
 qs:[q('Faltou kongnese. Quantos lanches do cardápio ficam prejudicados?',['Um','Três','Todos os gourmets'],2,'São os 8 da linha gourmet.'),
 q('Na hora de empanar, use:',['Ovo','Água','Leite'],0,'É padrão da casa: sempre ovo.'),
 sep('Uacari',['Caramelizada','Crispy'],0,'Uacari é o docinho: cebola caramelizada.'),sep('Gibão',['Caramelizada','Crispy'],1,'Gibão é o barulhento: cebola crispy.'),
 ordem('Coloque o empanado na ordem',['Farinha','Ovo','Farinha de empanar','Fritura'],'Farinha, ovo, farinha de empanar e óleo.')]},
{n:'Fritas e petiscos',d:'Peso certo, óleo certo, tempo certo',k:['frangoemp'],cards:[
 `<h2>Batata tem peso</h2>${linhaCard('Pequena e combo','150 g')}${linhaCard('Média','400 g')}${linhaCard('Grande','600 g')}${linhaCard('Recheadas','600 g','Com bacon e cheddar, bacon e catupiry, mussarela, ou mussarela e bacon')}<p style="margin-top:12px">Pese. No olho, a casa perde dinheiro ou o cliente perde batata.</p>`,
 `<h2>Duas fritadeiras, ao mesmo tempo</h2><div class="duo"><div><strong>Batata</strong>Uma fritadeira<br>Até 15 min</div><div><strong>Petisco</strong>Outra fritadeira<br>Até 30 min</div></div><p>Chegaram batata e petisco na mesma comanda? <b>Comece os dois na hora.</b> Um não espera o outro.</p><p>Cada um na sua fritadeira. Ficou pronto, marque e toque o sino.</p><p><b>Regra da casa:</b> na mesa, a batata chega <b>sempre primeiro</b>. Ela não espera o lanche.</p><p>Óleo até <b>180 °C</b>. Escuro, com espuma, fumaça ou cheiro forte, é hora de trocar.</p>`,
 `<h2>Molho acompanha petisco</h2><p>Confira na comanda qual o cliente escolheu:</p><ul class="ing"><li>Kongnese</li><li>Tártaro da casa</li><li>Cremoso de pimenta</li><li>Geleia de abacaxi com pimenta</li><li>Geleia de maracujá com pimenta</li></ul><p style="margin-top:12px">Os petiscos servem de 2 a 3 pessoas. Capriche na montagem: a mesa toda olha.</p>`],
 qs:[sep('Fritas do combo',['150 g','400 g'],0,'Combo e pequena: 150 g.'),sep('Isca de frango',['Até 15 min','Até 30 min'],1,'É petisco: até 30 minutos.'),
 q('Chega quibe e fritas na mesma comanda. O que você faz?',['Faço o quibe e depois a fritas','Começo os dois na hora, cada um na sua fritadeira','Faço a fritas e depois o quibe'],1,'São duas fritadeiras: uma para batata, outra para petisco. Um não espera o outro.'),
 q('O óleo está escuro e soltando fumaça.',['Completo com óleo novo','Abaixo o fogo e sigo','Paro de usar e troco'],2,'Óleo velho estraga o sabor e faz mal. Troque só depois de esfriar.'),
 q('Qual o peso da fritas média?',['300 g','400 g','600 g'],1,'Média 400 g, grande 600 g.')]},
{n:'Cozinha segura',d:'Quatro temperaturas que protegem o cliente',k:['frango'],cards:[
 `<h2>Decore quatro números</h2>${linhaCard('Geladeira','até 5 °C')}${linhaCard('Freezer','−18 °C')}${linhaCard('Cozinhou? O centro chega a','70 °C')}${linhaCard('Esperando quente','acima de 60 °C','Por no máximo 6 horas')}<p style="margin-top:12px">Entre 5 °C e 60 °C, as bactérias crescem rápido. São as referências da norma da Anvisa para serviços de alimentação (RDC 216).</p>`,
 `<h2>Data, ordem e alergia</h2><p><b>Data em tudo.</b> Abriu ou produziu, escreva o dia. O que vence primeiro fica na frente.</p><p><b>Perguntaram de alergia?</b> Leia o rótulo e responda com certeza. Se não souber, diga “não sei, vou confirmar”.</p><p><b>Panela quente e óleo:</b> avise “quente!” ao passar. Fogo no óleo se apaga com tampa. <b>Nunca com água.</b></p>`],
 qs:[sep('Frango pronto para servir',['60 °C no centro','70 °C no centro'],1,'No centro da parte mais grossa.'),sep('Geladeira das carnes',['Até 5 °C','Até 12 °C'],0,'Acima de 5 °C, a bactéria cresce.'),
 q('Pegou fogo no óleo da panela.',['Jogo água','Desligo o fogo e tampo','Levo a panela para fora'],1,'Água faz o óleo explodir em chamas. Se não apagar, saia e ligue 193.'),
 q('Dois potes de molho, um de hoje e um de ontem. Qual usar?',['O de ontem, se está na validade','O de hoje','Misturo os dois'],0,'O que vence primeiro sai primeiro. Nunca misture.')]},
VIVO('Sábado, 22h','Fritadeira cheia e a kongnese acabando',['carne','kongnese'],`${lanche(['carne','kongnese'],'pic')}<h2>Casa lotada</h2><p>O salão encheu depois da chuva. Você está na cozinha.</p><p>O que você faz em cada situação?</p>`,[
 cena('Restam poucas porções de kongnese e ainda são 22h.',['Aviso quando acabar','Aviso agora e já começo outra produção','Espero a gerente perceber'],1,'Aviso cedo vira solução. Aviso tarde vira pedido errado.'),
 cena('O garçom pergunta se o quibe tem leite. Você não tem certeza.',['“Acho que não.”','“Vou ler o rótulo e já respondo.”','“Pergunta para o caixa.”'],1,'O nosso é recheado com requeijão. Alergia se responde com certeza.'),
 cena('Três fritas de combo e um bolinho de costela na mesma mesa.',['Espero o bolinho ficar pronto para começar as fritas','Fritas em uma fritadeira e bolinho na outra, já','Tudo junto na mesma fritadeira'],1,'As duas trabalham ao mesmo tempo, e a mesa espera menos.'),
 cena('Mesa 5: a fritas está pronta e o lanche ainda demora 5 minutos.',['Espero o lanche para sair tudo junto','Marco pronto e toco o sino: a batata vai primeiro','Deixo na bancada até a chapa avisar'],1,'Regra da casa: na mesa, a batata chega sempre primeiro. Ela sai quentinha e o cliente já começa a comer.'),
 cena('Caiu um copo e quebrou perto da batata porcionada.',['Tiro os cacos e uso','Descarto a batata perto do vidro e registro','Lavo a batata'],1,'Vidro não se arrisca. Registre a perda.'),
 cena('Fechamento. Sobraram geleias e petiscos.',['Guardo sem anotar','Confiro o estoque e preencho a lista','Deixo para quem abrir'],1,'Lista se faz conferindo, não de cabeça.')])];

/* ================= BARTENDER ================= */
const BAR=[
{n:'Bar pronto',d:'A abertura do setor que sai primeiro',k:['tomate','alface'],cards:[
 `<h2>Bebida é a primeira boa impressão</h2>${passos([['1','Tire do freezer.','Açaí e sorvete, alguns minutos antes. Ligue e confira a máquina de sorvete.'],['2','Esprema.','Laranja do dia.'],['3','Corte.','Frutas e guarnições, já lavadas.'],['4','Reponha.','Gelo, copos, taças e bebidas geladas.'],['5','Produza.','Molho tártaro, embalado e com data.']])}`,
 `<h2>O bar faz mais que bebida</h2><p>Também saem daqui <b>açaí, milkshake, creme, cascão, sundae e churros</b>.</p><p>Gelo é alimento: use pegador ou pá, <b>nunca a mão nem o copo</b>. Copo que quebra no gelo contamina tudo.</p><p>Copo de vidro lascado sai de uso na hora.</p>`],
 qs:[q('Como se pega gelo?',['Com o copo','Com pá ou pegador','Com a mão limpa'],1,'Copo pode quebrar dentro do gelo.'),
 sep('Churros',['Sai do bar','Sai da cozinha'],0,'Churros é do bar.'),sep('Fritas',['Sai do bar','Sai da cozinha'],1,'Fritas é da cozinha. A bebida do combo é sua.'),
 q('Um copo quebrou dentro do gelo.',['Tiro os cacos','Jogo todo o gelo fora, limpo e reponho','Uso só o gelo de cima'],1,'Vidro no gelo não se enxerga.'),
 escolhe('O que o bar prepara?',['Açaí','Milkshake','Molho tártaro','Sundae'],['Frango à passarinho','Cebola crispy'],'Açaí, gelados, churros, sucos e tártaro são do bar.')]},
{n:'Copo certo',d:'Medidas e montagens',k:['mel'],cards:[
 `<h2>300 ou 500</h2>${linhaCard('Suco natural','300 ou 500 ml','Laranja e limão. Morango também em 500 ml.')}${linhaCard('Milkshake','300 ou 500 ml','Chocolate, baunilha, morango ou paçoca')}${linhaCard('Açaí','300 ou 500 ml','Puro, batido, com até 3 acompanhamentos')}${linhaCard('Creme de morango','355 ml')}<p style="margin-top:12px"><b>No combo</b>, suco e milkshake são sempre de 300 ml.</p>${fala('A comanda não diz?','Pergunte ao garçom: “Com gelo? Com açúcar?”')}`,
 `<h2>Três sundaes, três caras</h2>${linhaCard('Colors','colorido','Calda e confete')}${linhaCard('Nut','crocante','Calda e castanha de caju')}${linhaCard('Nutella','forrado','Copo todo com Nutella por dentro e granulado')}<p style="margin-top:12px">Em todos, o cliente escolhe: baunilha, chocolate ou misto.</p><p><b>Atenção:</b> Nut leva castanha e Nutella leva avelã. Use utensílio limpo no pedido de quem tem alergia.</p>`],
 qs:[escolhe('Monte um Sundae Nut',['Sorvete','Calda','Castanha de caju'],['Confete','Nutella no copo'],'Nut é castanha. Confete é do Colors.'),
 escolhe('Monte um Sundae Nutella',['Sorvete','Nutella no copo','Granulado'],['Castanha de caju','Confete'],'O copo vai todo forrado de Nutella.'),
 q('Quantos acompanhamentos vão no açaí?',['Até 2','Até 3','Quantos quiser'],1,'Até 3. Acima disso, é adicional pago.'),
 sep('Milkshake do combo',['300 ml','500 ml'],0,'No combo é sempre 300 ml.'),
 q('Comanda: “suco de laranja 500”. Sem mais nada.',['Faço com açúcar','Pergunto sobre gelo e açúcar','Faço sem gelo'],1,'Perguntar leva 5 segundos. Refazer leva 5 minutos.')]},
{n:'Rapidez e responsabilidade',d:'Bebida primeiro, álcool com cuidado',k:['cheddar'],cards:[
 `<h2>Bebida pronta sai na hora</h2><p>Lata, água e cerveja não esperam nada: saem <b>assim que o pedido chega</b>.</p><p>As preparadas têm meta de <b>15 minutos</b>. Tente bem menos: a mesa ainda está escolhendo o lanche.</p><p>Sobremesa só começa quando o garçom pedir. Sorvete adiantado derrete.</p>`,
 `<h2>Cerveja e chopp</h2>${linhaCard('Balde','5 garrafas','Heineken ou Sol R$ 49,99. Stella Gold R$ 59,99.')}${linhaCard('Chopp Astúria','R$ 9,99','Até as 22h, de terça a sexta')}${linhaCard('Preparo de Cozumel','R$ 10,99','Limão e sal, para a cerveja do cliente')}<p style="margin-top:12px"><b>Menor de 18 não bebe aqui.</b> Quem confere o documento é o garçom, na mesa, antes de lançar o pedido.</p><p>Chopp e cerveja só saem com o pedido lançado pelo garçom ou pelo caixa.</p>`],
 qs:[q('Chegam juntos: duas Cocas e um milkshake.',['Faço o milkshake e mando tudo','Mando as Cocas já e faço o milkshake','Espero o lanche'],1,'O que está pronto não espera.'),
 q('Quantas garrafas vão no balde?',['4','5','6'],1,'São 5.'),
 q('O que vai no preparo de Cozumel?',['Limão e sal','Laranja e açúcar','Limão e açúcar'],0,'Limão e sal, para a cerveja do cliente.'),
 q('Quando começar o sundae da mesa que ainda está jantando?',['Agora, para adiantar','Quando o garçom pedir','Junto com o lanche'],1,'Sorvete não espera.')]},
VIVO('Quinta de calor','Todo mundo com sede ao mesmo tempo',['bacon'],`<h2>20h, bar cheio</h2><p>Quatro mesas chegaram juntas e todas pediram bebida.</p><p>Você comanda o bar. O que faz?</p>`,[
 cena('Seis comandas: três só com lata, três com suco.',['Faço na ordem exata','Despacho as latas e emendo os sucos','Faço os sucos primeiro'],1,'Três mesas atendidas em um minuto.'),
 cena('Acabou a laranja espremida.',['Digo que acabou o suco','Espremo mais e aviso o garçom do tempo','Ofereço só refrigerante'],1,'O cliente aceita esperar quando sabe quanto.'),
 cena('Comanda do açaí: “cliente alérgico a amendoim”.',['Só não coloco amendoim','Uso utensílio limpo e confiro paçoca e granola','Faço como os outros'],1,'Paçoca é amendoim. E a granola pode ter: leia o rótulo.'),
 cena('Um copo cai e quebra ao lado da pia.',['Junto com a mão','Isolo, varro, embrulho os cacos e registro','Empurro para o canto'],1,'Ninguém se corta e a quebra entra no controle.'),
 cena('Chegam juntos: dois sucos e um sundae.',['Sundae primeiro','Sucos primeiro, sundae por último e toco o sino','Tudo ao mesmo tempo'],1,'O sundae derrete. Ele fica pronto por último e sai na hora.'),
 cena('Fim da noite. O freezer está vazio.',['Reponho as bebidas e faço a lista contando','Amanhã alguém repõe','Anoto de cabeça'],0,'Bebida reposta hoje está gelada amanhã.')])];

/* ================= CAIXA ================= */
const CAIXA=[
{n:'Abrir sem susto',d:'O caixa que começa certo fecha certo',k:['mussarela'],cards:[
 `<h2>Teste antes do cliente</h2>${passos([['1','Dinheiro.','Conte o que está na gaveta e anote.'],['2','Sistema.','Ligue o PDV e confira a internet.'],['3','Papel.','Teste a impressora e a bobina.'],['4','Cartão.','Teste a maquininha.'],['5','Cozinha.','Mande um teste e veja se chegou.'],['6','Promoção.','Ative a do dia no cardápio.']])}`,
 `<h2>Atender no balcão</h2><p>Mesmo ocupado, <b>olhe e cumprimente</b>. “Boa noite! Já falo com você” segura qualquer fila.</p>${linhaCard('Aceitamos','crédito, débito, Pix e dinheiro')}${linhaCard('Ainda não aceitamos','cartão alimentação')}${linhaCard('Telefone do balcão','(64) 99266-7645','O WhatsApp dos pedidos não recebe ligação.')}`],
 qs:[ordem('Coloque a abertura na ordem',['Contar o dinheiro da gaveta','Ligar o sistema','Testar impressora e maquininha','Testar a comunicação com a cozinha','Ativar a promoção do dia'],'Dinheiro primeiro. A promoção entra com tudo funcionando.'),
 q('O dinheiro na gaveta não bate com o fechamento de ontem.',['Começo assim mesmo','Anoto e aviso a gerente antes de abrir','Espero o fim da noite para ver'],1,'Diferença se registra na hora, antes da primeira venda.'),
 q('Você está no telefone e chega um cliente.',['Viro de lado','Faço contato visual e um sinal de “já vou”','Desligo o telefone'],1,'Quem foi visto espera com paciência.'),
 q('“Vocês aceitam cartão alimentação?”',['“Aceitamos.”','“Ainda não. Temos crédito, débito, Pix e dinheiro.”','“Não.”'],1,'Diga o que pode, não só o que não pode.')]},
{n:'Lançar certo',d:'Combo, promoção e pedido sem erro',k:['carne','mussarela','bacon','kongnese'],cards:[
 `<h2>Um item para cada promoção</h2>${linhaCard('Terça','2 hambúrgueres','+ “Batata M - PROMO DE TERCA”')}${linhaCard('Quarta','sanduíche + R$ 9,99','+ “SAGUI - PROMO DE QUARTA”')}${linhaCard('Quinta','hambúrguer + batata M','+ “REFRI LATA - PROMO DE QUINTA”')}${linhaCard('Sexta','3 hambúrgueres','“PROMO DE SEXTA - 3 hambúrgueres + Batata Grande grátis”')}<p style="margin-top:12px">Lance sempre pelo item da promoção. Assim o estoque baixa e o relatório fica certo.</p>`,
 `<h2>Pedido em quatro perguntas</h2>${passos([['1','Qual lanche?','Nome completo.'],['2','Qual o ponto?','Ao ponto ou bem passado.'],['3','Tira ou põe algo?','Vai na observação.'],['4','Fritas e bebida por R$ 14,99?','A oferta que vale com qualquer lanche.']])}${fala('Antes de enviar, repita','“Um X-Bacon bem passado, sem ovo, com fritas e Coca Zero. Certinho?”')}`],
 qs:[q('Sexta: três hambúrgueres. Como lançar?',['Três lanches e uma batata com desconto','Pelo item “PROMO DE SEXTA”','Três lanches e aviso a cozinha'],1,'O item da promoção já traz a batata grande.'),
 q('Quinta: Orangotango e batata média. O que o cliente ganha?',['Refri lata','Sagui','Batata grande'],0,'Quinta é dia do refri lata.'),
 q('Onde vai o “sem cebola”?',['Falo com a chapa','Na observação do item','No nome do cliente'],1,'Escrito não se esquece.'),
 q('O pedido foi lançado duas vezes. O que fazer?',['Deixo e resolvo depois','Aviso a cozinha na hora e cancelo com o motivo certo','Peço para o garçom resolver'],1,'A cozinha precisa saber antes de começar o segundo lanche.'),
 q('Bombeiro pede o desconto da casa. Como é?',['20%, menos nos itens em promoção','50% em tudo','Não existe'],0,'São 20%, fora os produtos em promoção.')]},
{n:'Receber e fechar',d:'Dinheiro conferido, noite tranquila',k:['cheddar'],cards:[
 `<h2>Receba em voz alta</h2>${fala('Dinheiro','“São 56,98. Recebi 100. Seu troco é 43,02.”')}<p style="margin-top:12px">Deixe a nota do cliente à vista até entregar o troco.</p><p><b>Pix:</b> confira a entrada no sistema ou no banco. Print de comprovante não prova pagamento.</p><p><b>Taxa de serviço</b> é opcional. Se o cliente não quiser, tire com a mesma simpatia.</p>`,
 `<h2>Fechamento</h2>${passos([['1','Conte.','O dinheiro da gaveta.'],['2','Confira.','Sangrias, cartões e Pix com o relatório.'],['3','Registre.','Qualquer diferença, para mais ou para menos.'],['4','Envie.','Fotos dos comprovantes dos diaristas no grupo.']])}<p style="margin-top:10px">Deu diferença, para mais ou para menos? Conte de novo, registre e avise a gerente. Todo valor fica no caixa.</p>`],
 qs:[q('Conta de R$ 56,98, nota de R$ 100. Qual o troco?',['R$ 43,02','R$ 44,02','R$ 53,02'],0,'100,00 − 56,98 = 43,02.'),
 q('O cliente mostra o print do Pix, mas não caiu.',['Libero, vi o comprovante','Espero cair ou peço outra forma, com educação','Acuso de golpe'],1,'“Ainda não apareceu aqui, vamos aguardar um minutinho?”'),
 q('O relatório diz R$ 850 e você contou R$ 860. Qual o primeiro passo?',['Contar de novo com calma','Fechar o caixa assim mesmo','Refazer todas as vendas'],0,'Conte de novo. Se continuar diferente, registre os R$ 10 no fechamento e avise a gerente.'),
 q('O cliente não quer pagar a taxa de serviço.',['Peço para ele falar com o garçom','Tiro na hora, sem constranger','Chamo a gerente'],1,'A taxa é opcional.')]},
VIVO('Domingo, 20h','Fila, telefone e WhatsApp juntos',['tomate'],`<h2>Você é o rosto do balcão</h2><p>Três pessoas na fila, um pedido por telefone e o tablet apitando.</p>`,[
 cena('Primeiro da fila: “Tem alguma coisa boa para dois?”',['“Olha o cardápio.”','“Tem! Dois Orangotangos e uma fritas média para dividir. Gostam de bacon?”','“Tudo é bom.”'],1,'Sugestão pronta anda a fila e vende melhor.'),
 cena('“Meu pedido está demorando muito!”',['“A cozinha está cheia.”','“Desculpe pela espera. Vou ver agora e já volto com o tempo certo.”','“Já vai sair.”'],1,'Desculpa, ação e retorno. Não prometa sem conferir.'),
 cena('Pedido do app aguardando aceite.',['Aceito na hora e confiro os itens','Termino a fila toda antes','Deixo para depois'],0,'Pedido sem aceite é cliente achando que a casa fechou.'),
 cena('Cliente pede para cancelar. A chapa já começou.',['Cancelo na hora','Falo com a chapa e chamo a gerente para decidir','Digo que é impossível'],1,'Quem decide exceção é a gerente.'),
 cena('Senhora pergunta se o X-Salada tem glúten.',['“Acho que não.”','“O pão tem. Vou confirmar o resto na cozinha.”','“Pode comer.”'],1,'Restrição alimentar se confirma, sempre.'),
 cena('Cliente: “Atendimento nota dez!”',['“Obrigado! Se puder avaliar no Google, ajuda muito a gente.”','“Valeu.”','“Que bom! Próximo!”'],0,'Peça na hora do elogio, sem trocar por brinde.')])];

/* ================= DESPACHO (quem fica dentro) ================= */
const DESPACHO=[
{n:'A regra do S.A.C.O.',d:'Confira antes de lacrar',k:['carne','mussarela'],cards:[
 `<h2>Confira o S.A.C.O.</h2><p>Você é a última pessoa que vê o pedido aberto. Com a comanda na mão:</p>${passos([['S','Sanduíches.','Quantidade e nome de cada um.'],['A','Acompanhamentos.','Fritas, petiscos e molhos.'],['C','Copos.','Bebidas, milkshake, açaí e sorvete.'],['O','Observações.','“Sem ovo”, talher, troco.']])}<p style="margin-top:10px">Conferiu, <b>lacrou</b>. Depois do lacre, ninguém abre: nem você, nem o motoboy.</p>`,
 `<h2>Monte para viajar</h2><p><b>Quente com quente, frio com frio.</b> Lanche e fritas em uma sacola. Milkshake, açaí e bebidas em outra.</p><p>Copo em pé e bem tampado. Nada de bebida em cima do lanche.</p><p>Deixe a saída de vapor da fritas livre, para ela não murchar.</p><p><b>Mais de uma sacola?</b> Marque em cada uma o número do pedido e “1 de 2”, “2 de 2”.</p>`],
 qs:[escolhe('Comanda: 1 Uacari sem cebola, fritas e Coca Zero. O que você confere?',['1 Uacari','Fritas 150 g','Coca Zero','“Sem cebola” no lanche'],['Coca normal','Batata grande'],'S.A.C.O.: sanduíche, acompanhamento, copo e observação.'),
 sep('Milkshake',['Com o lanche','Em outra sacola'],1,'Frio com frio.'),
 q('Quando lacrar?',['Quando o lanche chega da chapa','Depois do S.A.C.O. inteiro','Quando o motoboy chega'],1,'O lacre diz: “alguém conferiu tudo”.'),
 q('O pedido foi em duas sacolas. Como o motoboy sabe?',['Ele percebe','Marco “1 de 2” e “2 de 2” e aviso na entrega','Amarro uma na outra'],1,'A segunda sacola esquecida é uma viagem perdida.'),
 q('Você já lacrou e ficou em dúvida sobre a bebida.',['Mando assim','Abro, confiro e coloco um lacre novo','Pergunto ao motoboy'],1,'Aqui dentro ainda dá para corrigir.')]},
{n:'O relógio do despacho',d:'Do aceite até a saída',k:['bacon'],cards:[
 `<h2>Três tempos</h2><div class="duo"><div><strong>25 min</strong>Pedido sai da loja</div><div><strong>40 min</strong>Chega ao cliente</div></div><p>Pedido pronto sai em até <b>5 minutos</b>. Passou de <b>10</b>, é vermelho: aja na hora.</p><p>Aceite o pedido do aplicativo assim que ele tocar.</p>`,
 `<h2>Olhe dois passos à frente</h2>${passos([['1','Chame antes.','Avise o motoboy quando o lanche estiver terminando, não quando esfriar.'],['2','Junte por bairro.','O mais antigo define a hora da saída.'],['3','Marque a saída.','No momento em que a moto sai.']])}${fala('Vai atrasar? Avise antes de o cliente perguntar','“Oi, Marina! Aqui é do Mr. Kong. Seu pedido sai em 10 minutos. Desculpe a demora.”')}`],
 qs:[q('Em quanto tempo o pedido pronto precisa sair?',['Até 5 minutos','Até 15 minutos','Quando juntar três'],0,'5 minutos é a meta. 10 é vermelho.'),
 sep('Pronto há 11 minutos',['Dentro da meta','Alerta vermelho'],1,'Passou de 10 minutos.'),
 q('Quando chamar o motoboy?',['Com o lanche terminando','Com a sacola já lacrada há um tempo','Quando o cliente ligar'],0,'Ele chega junto com a sacola.'),
 q('Quando marcar a saída no sistema?',['Quando lacro','Quando a moto sai','No fim da noite'],1,'Só assim o tempo de entrega fica certo.')]},
{n:'Passar para o motoboy',d:'A entrega começa no balcão',k:['alface'],cards:[
 `<h2>Diga quatro coisas</h2>${passos([['1','Pedido.','Número e nome do cliente.'],['2','Sacolas.','Quantas são e qual leva gelado.'],['3','Pagamento.','Pago, maquininha ou dinheiro. Entregue o troco contado.'],['4','Endereço.','Bairro, número, bloco e referência.']])}${fala('Fale assim','“Pedido 48, Marina. Duas sacolas, a menor é milkshake. Dinheiro, troco para 100. Condomínio, bloco B.”')}`,
 `<h2>Endereço se confere aqui dentro</h2><p>Faltou número, bloco ou referência? <b>Ligue para o cliente antes de a moto sair.</b></p><p>Quando o motoboy voltar, confira com ele o dinheiro, a maquininha e o que aconteceu na rua.</p><p>Cliente reclamou? Peça desculpas, descubra o que faltou e chame a gerente para decidir a solução.</p>`],
 qs:[escolhe('O que você diz ao entregar a sacola?',['Número e nome','Quantas sacolas','Forma de pagamento','Endereço e referência'],['Quem fez o lanche','Hora em que você chegou'],'Quatro informações, dez segundos.'),
 q('O endereço veio sem número.',['O motoboy procura','Ligo para o cliente antes de a moto sair','Mando para o centro do bairro'],1,'Um minuto no telefone evita vinte na rua.'),
 q('Pagamento em dinheiro: conta de R$ 62, troco para R$ 100. Quanto de troco vai junto?',['R$ 28','R$ 38','R$ 48'],1,'100 − 62 = 38.'),
 ordem('Coloque o despacho na ordem',['Conferir o S.A.C.O.','Lacrar','Passar as quatro informações','Marcar a saída','Conferir o retorno'],'Conferiu, lacrou, passou, marcou e conferiu a volta.')]},
VIVO('Balcão cheio de sacolas','Você comanda as saídas',['carne','kongnese'],`<h2>Terça, chovendo</h2><p>Muito pedido de casa, dois motoboys na rua e o tablet tocando.</p><p>Como você organiza?</p>`,[
 cena('Três sacolas prontas: duas para bairros vizinhos, uma do outro lado.',['Mando as três com o mesmo motoboy','Junto as vizinhas e chamo outro para a terceira','Espero a chuva parar'],1,'Juntar o que é perto protege o tempo de todos.'),
 cena('Na conferência, falta o molho.',['Lacro e aviso o cliente','Busco o molho e confiro o resto','Peço para o motoboy lembrar'],1,'Achou aqui dentro, custou 10 segundos.'),
 cena('Nenhum motoboy livre nos próximos 15 minutos.',['Espero alguém voltar','Aviso a gerente e os clientes com o novo horário','Paro de olhar o tablet'],1,'Quem sabe do atraso cedo consegue resolver.'),
 cena('Motoboy na rua: “Ninguém atende na portaria.”',['Peço para ele esperar sem prazo','Ligo para o cliente e dou uma orientação ao motoboy','Mando voltar na hora'],1,'Você tem o contato e o histórico do pedido.'),
 cena('Cliente liga: “Veio Coca normal, pedi Zero.”',['“O motoboy trocou.”','“Desculpe. Vou resolver agora com a gerente e já retorno.”','“É parecida.”'],1,'Pode ser diabetes. Leve a sério e retorne.'),
 cena('O motoboy volta com o dinheiro de três entregas.',['Guardo e confiro amanhã','Confiro com ele, pedido por pedido','Coloco na gaveta'],1,'Conferido na hora, com os dois juntos.')])];

/* ================= MOTOBOY ================= */
const DELIVERY=[
{n:'Antes da moto, a R.O.T.A.',d:'Confira sem abrir a sacola',k:['carne','mussarela'],cards:[
 `<h2>Confira a R.O.T.A.</h2><p>A sacola vem lacrada. Quem conferiu os itens foi o caixa delivery. Você confere <b>por fora</b>:</p>${passos([['R','Recibo.','Número do pedido e nome do cliente.'],['O','Olho no lacre.','Lacre inteiro. Quantas sacolas são?'],['T','Troco.','Já pago, maquininha ou dinheiro? Conte o troco na hora.'],['A','Aonde.','Bairro, número, bloco e referência.']])}`,
 `<h2>Algo não bate? Volte ao balcão</h2><p>Lacre solto, sacola molhada, bebida vazando ou endereço incompleto: <b>devolva para o caixa delivery antes de sair</b>.</p><p>A sacola lacrada fica lacrada até a mão do cliente.</p><p>Recibo diz “1 de 2”? Procure a segunda sacola.</p>`],
 qs:[q('O que é o “O” de R.O.T.A.?',['Olho no lacre','Ordem de chegada','Outro pedido'],0,'Lacre inteiro e número de sacolas.'),
 q('O lacre está solto.',['Aperto com a mão','Devolvo ao caixa delivery para conferir e lacrar de novo','Entrego e explico'],1,'O lacre é a garantia do cliente e a sua.'),
 q('No recibo está escrito “1 de 2”.',['Saio com esta','Pergunto pela segunda sacola','Ligo para o cliente'],1,'Quase sempre é a sacola gelada.'),
 escolhe('O que você confere antes de sair?',['Número e nome','Lacre','Pagamento e troco','Endereço'],['Ponto da carne','Peso da batata'],'O que está dentro é do caixa delivery. Por fora, é com você.'),
 q('Recebeu o troco do balcão.',['Coloco no bolso e saio','Conto junto com quem entregou','Conto na porta do cliente'],1,'Contado a dois, ninguém tem dúvida depois.')]},
{n:'No caminho',d:'Comida inteira, motoboy inteiro',k:['bacon'],cards:[
 `<h2>Arrume a bag</h2><p>Bebida e gelado <b>em pé</b>, separados do quente. Lanche na parte plana, sem peso em cima.</p><p>Feche a bag por inteiro, principalmente na chuva. Limpe por dentro todo dia.</p><p>Duas entregas? A <b>primeira parada</b> fica por cima.</p>`,
 `<h2>Chegar bem vem antes de chegar rápido</h2><p>Capacete preso, farol ligado e celular no suporte. <b>Precisa mexer no celular? Pare a moto.</b></p><p>A meta é o cliente receber em 40 minutos, contando o preparo. Se o tempo apertar, a loja avisa o cliente. Não é você quem compensa na velocidade.</p><p>Caiu, quebrou ou o lugar parece perigoso? Fique em local seguro e ligue para a loja.</p>`],
 qs:[sep('Milkshake na bag',['Em pé, longe do quente','Deitado, junto do lanche'],0,'Em pé e separado.'),
 q('O pedido está atrasado e o sinal fechou.',['Paro. A loja avisa o cliente','Sigo devagar','Procuro um atalho pela calçada'],0,'Chegar bem vem primeiro.'),
 q('O cliente está ligando e você está pilotando.',['Atendo no viva-voz','Paro em lugar seguro e atendo','Atendo com uma mão'],1,'Parou, atendeu.'),
 q('Duas entregas na bag. Qual fica por cima?',['A da primeira parada','A mais pesada','A última'],0,'Você acha rápido e não mexe na outra.')]},
{n:'Na porta do cliente',d:'Trinta segundos que valem a nota',k:['alface'],cards:[
 `<h2>Você é o Mr. Kong na rua</h2>${fala('Fale assim','“Boa noite, Marina? Pedido do Mr. Kong. O milkshake está nesta sacola. Bom apetite!”')}<p style="margin-top:12px">Confirme o nome, mostre onde está o gelado e entregue na mão.</p><p>Pedido de aplicativo pode pedir um <b>código</b>. Digite antes de ir embora.</p>`,
 `<h2>Receber na porta</h2><p><b>Cartão:</b> confira o valor na tela e espere “aprovado”.</p><p><b>Dinheiro:</b> conte em voz alta e entregue o troco.</p><p><b>Pix:</b> confirme com a loja se caiu.</p><p>Voltou? Preste contas de cada pedido no balcão, junto com o caixa delivery.</p>`],
 qs:[q('O cliente abriu a porta. O que vem primeiro?',['Cobrar','Cumprimentar e confirmar o nome','Tirar a foto'],1,'Confirmar o nome evita trocar o pedido.'),
 q('Ninguém atende na portaria.',['Volto para a loja','Ligo para o cliente e aviso o caixa delivery','Deixo com um vizinho'],1,'Ligue, avise e siga a orientação da loja.'),
 q('O cliente diz que já fez o Pix.',['Confirmo com a loja antes de entregar','Olho o comprovante e entrego','Digo que só aceito dinheiro'],0,'“Um minutinho, vou confirmar com a loja.”'),
 ordem('Coloque a entrega na ordem',['Conferir a R.O.T.A.','Arrumar a bag','Confirmar o nome na porta','Receber ou digitar o código','Prestar contas no balcão'],'Conferiu, arrumou, confirmou, recebeu e prestou contas.')]},
VIVO('Noite de chuva','Você, a moto e a cidade molhada',['carne','kongnese'],`<h2>Terça, chovendo</h2><p>Duas entregas na bag, trânsito lento e pista lisa.</p><p>O que você faz?</p>`,[
 cena('No balcão, entregam uma sacola. O recibo diz bloco B, sem número do apartamento.',['Descubro lá','Peço ao caixa delivery para confirmar antes de eu sair','Ligo da portaria'],1,'O “A” da R.O.T.A.: aonde.'),
 cena('Pista alagada no caminho.',['Passo devagar','Paro em lugar seguro e aviso a loja','Sigo o carro da frente'],1,'Não dá para ver buraco debaixo da água.'),
 cena('Você freou e a bebida vazou na sacola.',['Entrego e explico','Ligo para a loja antes de seguir','Seco por fora e entrego'],1,'A loja decide se repõe e avisa o cliente.'),
 cena('Cliente: “Demorou, hein?”',['“É a chuva.”','“Desculpe a espera. Está aqui, quentinho. Bom apetite!”','“Fala com a loja.”'],1,'Desculpa curta e simpatia mudam o fim da história.'),
 cena('Cliente abre e diz: “Veio Coca normal, pedi Zero.”',['“Não fui eu que montei.”','“Desculpe. Vou ligar para a loja agora para resolver.”','“É quase igual.”'],1,'Pode ser diabetes. Ligue na hora, da porta.'),
 cena('Cliente feliz na porta.',['Agradeço, desejo bom apetite e convido a avaliar','Só entrego','Aviso que estou com pressa'],0,'A última impressão fica.')])];

/* ================= ESPETEIRO ================= */
const ESPETO=[
{n:'Fogo na hora certa',d:'Espeto pronto quando a casa abre',k:['carne'],cards:[
 `<h2>O espeto traz o cliente cedo</h2><p>Muita gente come espetinho como jantinha. Quem chega às 17h30 quer comer às 17h45.</p><p>Por isso a churrasqueira fica pronta <b>na abertura</b>. Começar às 19h é perder a primeira turma.</p>${passos([['1','Acenda cedo.','Com acendedor próprio. Álcool líquido, nunca.'],['2','Separe.','Espetos na geladeira, tirados aos poucos.'],['3','Confira.','Mandioca, arroz, tropeiro e vinagrete com a cozinha.'],['4','Avise.','Diga ao salão e ao caixa quais sabores tem hoje.']])}`,
 `<h2>Segurança no fogo</h2><p>Luva, avental e cabelo preso. Nada de plástico ou pano perto da brasa.</p><p>Pegador do cru <b>não toca</b> no espeto pronto.</p><p>Queimou a pele? <b>Água corrente fresca</b> por vários minutos. Sem gelo, pasta ou manteiga. Avise a gerente.</p>`],
 qs:[q('Quando a churrasqueira precisa estar pronta?',['Às 19h','Na abertura da casa','Quando sair o primeiro pedido'],1,'Quem janta cedo é cliente do espeto.'),
 q('O fogo está fraco. Posso jogar álcool líquido?',['Pode, com cuidado','Nunca','Só um pouco'],1,'A chama sobe pelo jato e explode na mão.'),
 q('Queimou o dedo na grelha.',['Passo manteiga','Água corrente fresca e aviso a gerente','Coloco gelo'],1,'Gelo e manteiga pioram a queimadura.'),
 q('Por que avisar os sabores do dia ao salão?',['Para o garçom não vender o que não tem','Não precisa','Só por educação'],0,'Pedido do que acabou vira frustração.')]},
{n:'Espeto nunca sai sozinho',d:'As três montagens',k:['bacon'],cards:[
 `<h2>Três jeitos de servir</h2>${linhaCard('Com mandioca','o básico','Espeto + mandioca')}${linhaCard('Jantinha completa','+ R$ 9,99','Arroz, feijão tropeiro, mandioca e vinagrete')}${linhaCard('Jantinha com fritas','+ R$ 13,99','Arroz, feijão tropeiro, fritas e vinagrete')}<p style="margin-top:12px">Saiu só o espeto? <b>Está errado.</b></p>`,
 `<h2>Conheça os sabores</h2><ul class="ing"><li>Coxão mole</li><li>Fraldinha</li><li>Cupim</li><li>Frango com bacon</li><li>Kafta</li><li>Almôndega com queijo</li><li>Almôndega com bacon</li><li>Queijo coalho</li></ul><p style="margin-top:12px">Confira os da noite. A lista muda.</p><p><b>Avise o garçom, para quem não come porco:</b> frango com bacon e o feijão tropeiro (leva bacon, toucinho e calabresa).</p><p>Não come carne? Queijo coalho, sem o tropeiro.</p>`],
 qs:[escolhe('Monte a jantinha completa',['Espeto','Arroz','Feijão tropeiro','Mandioca','Vinagrete'],['Fritas','Alface'],'Completa leva mandioca. A outra leva fritas.'),
 escolhe('Monte a jantinha com fritas',['Espeto','Arroz','Feijão tropeiro','Fritas','Vinagrete'],['Mandioca','Farofa de ovo'],'As fritas entram no lugar da mandioca.'),
 q('A comanda diz “só o espetinho”. O que vai junto?',['Nada','Mandioca','Arroz'],1,'Espeto nunca sai sozinho.'),
 q('A comanda avisa: “não come porco”. Qual cuidado?',['Só evitar o frango com bacon','Evitar o frango com bacon e avisar do tropeiro','Nenhum'],1,'O tropeiro leva bacon, toucinho e calabresa.')]},
{n:'Ponto, tempo e sabor',d:'Dourado por fora, certo por dentro',k:['frango'],cards:[
 `<h2>Dois grupos</h2><div class="duo"><div><strong>Sempre bem assado</strong>Frango, kafta e almôndega</div><div><strong>Do gosto do cliente</strong>Coxão mole, fraldinha e outros cortes inteiros</div></div><p>Na carne moída, a bactéria da superfície vai para o meio. Por isso kafta e almôndega assam por inteiro, como o frango: <b>70 °C no centro</b>.</p>`,
 `<h2>15 minutos</h2><p>É a meta do pedido até o sino. Dica: deixe a carne em duas zonas, uma <b>quente para dourar</b> e outra <b>branda para terminar</b>.</p><p>Combine com a cozinha: arroz e tropeiro ficam quentes, acima de 60 °C, e entram no prato <b>quando o espeto sai</b>.</p><p>Espeto seco não sai. Faça aos poucos, não uma pilha.</p>`],
 qs:[sep('Kafta',['Sempre bem assada','Do gosto do cliente'],0,'É carne moída: assa por inteiro.'),sep('Fraldinha',['Sempre bem assada','Do gosto do cliente'],1,'Corte inteiro vai no ponto da comanda.'),sep('Frango com bacon',['Sempre bem assado','Do gosto do cliente'],0,'Frango nunca sai rosado.'),
 q('Qual a meta de tempo do espeto?',['15 minutos','30 minutos','45 minutos'],0,'15 minutos até o sino.'),
 q('Como evitar espeto seco?',['Assar tudo cedo','Assar aos poucos, conforme o movimento','Molhar com água'],1,'Pouco e sempre fresco.')]},
VIVO('Sunset do Kong','Som ao vivo, motos na praça, 18h',['carne','bacon'],`<h2>Chegou o motoclube</h2><p>Vinte pessoas com fome e o show começando.</p><p>É a sua hora.</p>`,[
 cena('Chegam 12 espetos de uma vez.',['Coloco todos no fogo alto','Separo frango e kafta primeiro, cortes inteiros depois','Faço de dois em dois'],1,'O mais demorado entra antes. Tudo sai junto.'),
 cena('Você termina a fraldinha e a jantinha ainda não veio da cozinha.',['Mando só o espeto','Passo para a zona branda e chamo a cozinha','Deixo no fogo alto'],1,'Espeto nunca sai sozinho, nem queimado.'),
 cena('Um frango dourou por fora e está rosado por dentro.',['Sirvo','Volto para a zona branda até cozinhar','Corto a parte rosada'],1,'Fogo alto demais doura e não cozinha.'),
 cena('Restam dois de cupim.',['Aviso salão e caixa agora','Espero acabar','Peço mais para a cozinha'],0,'Aviso cedo evita vender o que não tem.'),
 cena('O garçom pergunta: “O que tem para quem não come carne?”',['“Só salada.”','“Queijo coalho com mandioca, arroz e vinagrete. O tropeiro leva carne.”','“Tira a carne do espeto.”'],1,'Resposta pronta e honesta.'),
 cena('Fim da noite, ainda há brasa.',['Deixo apagar sozinha','Apago por completo, guardo o cru gelado e anoto as sobras','Cubro com papelão'],1,'Brasa esquecida é incêndio.')])];

/* ================= GERENTE ================= */
const GERENTE=[
{n:'A casa pronta às 17h',d:'Quatro olhares antes de abrir',k:['carne','mussarela','tomate'],cards:[
 `<h2>Gente, Geladeira, Limpeza, Lista</h2>${passos([['1','Gente.','Escala conferida, quem chegou, uniforme, quem atrasou.'],['2','Geladeira.','Insumos da noite. Falta algo? Resolva antes das 17h.'],['3','Limpeza.','Salão, mesas, banheiros e fachada.'],['4','Lista.','Pendências de ontem e checklist de cada setor.']])}`,
 `<h2>Roda de 5 minutos</h2><p>Junte a equipe antes de abrir. Três avisos e nada mais:</p>${passos([['1','A promoção do dia.',''],['2','O que está em falta.',''],['3','Um foco da noite.','Ex.: “Hoje todo mundo oferece sobremesa.”']])}<p style="margin-top:10px">Tem gente nova? Apresente e defina <b>quem acompanha</b>. Confira se o treino do setor está feito.</p>`],
 qs:[escolhe('O que entra na roda de 5 minutos?',['Promoção do dia','O que está em falta','Foco da noite'],['Bronca individual','Salário de alguém'],'Bronca é em particular. A roda é para alinhar.'),
 q('16h30: faltou pão brioche.',['Abro e vejo depois','Resolvo agora e já defino um plano B','Espero o primeiro pedido'],1,'Sem brioche não há lanche. Problema se resolve com a porta fechada.'),
 q('Um freelancer chegou sem fazer o treino.',['Vai direto para o salão','Faz o treino antes e fica com alguém experiente','Vai embora'],1,'Dez minutos de treino evitam uma noite de erro.'),
 q('Como fazer a lista de compras?',['De cabeça','Contando o estoque','Repetindo a da semana passada'],1,'Lista se faz conferindo.')]},
{n:'Os números da noite',d:'O placar em uma olhada',k:['cheddar','bacon'],cards:[
 `<h2>Decore o placar</h2>${linhaCard('Pedido completo','até 30 min')}${linhaCard('Chapa','até 8 min')}${linhaCard('Fritas, bar e espeto','até 15 min')}${linhaCard('Porções e petiscos','até 30 min')}${linhaCard('Entrega na porta','até 40 min')}${linhaCard('Cancelamentos','até 1,5%')}${linhaCard('Nota no Google','4,7')}${linhaCard('Checklists','80% ou mais')}`,
 `<h2>Número é pista, não bronca</h2><p>A chapa passou de 8 minutos? Vá até lá e pergunte: <b>faltou gente, insumo ou organização?</b></p><p>Olhe o placar <b>durante</b> a noite. No dia seguinte já não dá para salvar o cliente.</p><p>Desperdício aparece na contagem do estoque. Perda anotada mostra o que precisa melhorar.</p>`],
 qs:[sep('Chapa com 12 minutos',['Dentro da meta','Fora da meta'],1,'A meta da chapa é 8 minutos.'),sep('Petisco com 26 minutos',['Dentro da meta','Fora da meta'],0,'Porção tem até 30 minutos.'),sep('Entrega em 38 minutos',['Dentro da meta','Fora da meta'],0,'A meta é 40 minutos.'),
 q('A chapa está atrasando. Primeira atitude?',['Gritar “vamos!”','Ir até lá e descobrir o que falta','Esperar melhorar'],1,'Causa primeiro, solução depois.'),
 q('Quando olhar o placar?',['Só no fim do mês','Durante a noite','Quando o dono pedir'],1,'Durante a noite ainda dá para corrigir.')]},
{n:'Gente e cliente bravo',d:'O método O.R.A.',k:['ovo'],cards:[
 `<h2>O.R.A.!</h2><p>Para qualquer reclamação:</p>${passos([['O','Ouça.','Até o fim, sem se defender. Peça desculpas pelo que ele viveu.'],['R','Resolva.','Diga o que vai fazer e em quanto tempo.'],['A','Anote.','O que houve e a causa, para não repetir.']])}${fala('Fale assim','“Sinto muito, o senhor tem razão. Seu lanche novo sai em 10 minutos, e eu mesma trago.”')}`,
 `<h2>Elogio em público, correção em particular</h2><p>Corrija o <b>fato</b>, não a pessoa.</p>${fala('Em vez de “você é desatento”','“Dois pedidos saíram sem conferir hoje. O que aconteceu? Como a gente evita?”')}<p style="margin-top:12px">Termine com um combinado e volte para reconhecer quando melhorar.</p><p>Hora extra, falta e atraso: <b>registre no dia</b>. Cada um bate o próprio ponto.</p>`],
 qs:[ordem('Coloque o O.R.A. na ordem',['Ouvir até o fim','Pedir desculpas','Dizer a solução e o tempo','Anotar a causa'],'Ouvir, resolver, anotar.'),
 q('Um garçom errou dois pedidos. Como corrigir?',['Na frente de todos','Em particular, com o fato e um combinado','Mandando mensagem no grupo'],1,'Correção em público humilha e não ensina.'),
 q('Qual frase é sobre o fato?',['“Você nunca presta atenção.”','“A mesa 5 recebeu o lanche com ovo e pediu sem.”','“Você é lento.”'],1,'Fato se corrige. Rótulo só machuca.'),
 q('Alguém esqueceu de bater a entrada. O que fazer?',['Corrigir no painel, com o motivo','Deixar em branco','Resolver no fim do mês'],0,'O horário certo e o motivo ficam registrados no mesmo dia.')]},
VIVO('A noite é sua','Sábado cheio, um a menos na equipe',['carne','mussarela','bacon','kongnese'],`${lanche(B.oran.c,'pic')}<h2>Sábado, 20h</h2><p>Um garçom faltou, a casa encheu e a chapa está no limite.</p><p>Comande.</p>`,[
 cena('Faltou um garçom e há fila na porta.',['Atendo sozinha todas as mesas','Redivido as mesas e chamo um freela treinado','Fecho a porta'],1,'Primeiro redistribua, depois reforce.'),
 cena('Mesa 9: “Uma hora esperando! Vou embora!”',['“A casa está cheia.”','Ouço, peço desculpas e digo o tempo real do pedido','Deixo ir'],1,'O.R.A.: ouvir, resolver, anotar.'),
 cena('O chapeiro e o cozinheiro discutem na frente dos clientes.',['Grito mais alto','Separo os dois com calma e converso depois, em particular','Finjo que não vi'],1,'Primeiro o serviço volta. A conversa vem depois.'),
 cena('Um cliente diz que passou mal com o lanche.',['Digo que é impossível','Ofereço ajuda, anoto tudo, separo o alimento e aviso o dono','Dou um desconto e pronto'],1,'Saúde vem primeiro. Guarde as informações e avise na hora.'),
 cena('Chegou uma avaliação de 2 estrelas no Google.',['Respondo irritada','Agradeço, peço desculpas e chamo para conversar','Ignoro'],1,'A resposta é lida por todos os próximos clientes.'),
 cena('Fim da noite. A equipe deu conta.',['Cobro o que faltou','Agradeço, cito dois acertos e confiro o fechamento de cada setor','Vou embora primeiro'],1,'Reconhecimento na hora certa traz a equipe de volta amanhã.')])];

const TREINOS={
 garcom:{n:'Garçom',s:'Salão e mesas',c:'Garçom da Selva',f:GARCOM,k:B.oran.c},
 gerente:{n:'Gerente',s:'Equipe, metas e cliente',c:'Líder do Bando',f:GERENTE,k:B.king.c},
 caixa:{n:'Atendente de caixa',s:'Balcão, pedido e pagamento',c:'Guardião do Caixa',f:CAIXA,k:B.colobus.c},
 chapa:{n:'Chapeiro',s:'Hambúrguer e montagem',c:'Rei da Chapa',f:CHAPA,k:B.gibao.c},
 cozinha:{n:'Cozinheiro',s:'Produção, fritas e petiscos',c:'Mestre da Cozinha',f:COZINHA,k:B.xchi.c},
 bar:{n:'Bartender',s:'Bebidas, açaí e sobremesas',c:'Fera do Bar',f:BAR,k:B.uacari.c},
 despacho:{n:'Caixa delivery',s:'Quem confere, lacra e libera',c:'Torre de Comando',f:DESPACHO,k:B.sagui.c},
 delivery:{n:'Motoboy',s:'Rota, trânsito e porta do cliente',c:'Entregador da Selva',f:DELIVERY,k:B.sagui.c},
 espeteiro:{n:'Espeteiro',s:'Churrasqueira e jantinha',c:'Senhor do Fogo',f:ESPETO,k:B.dril.c}
};

/* ---------- desenho de cada setor ---------- */
const des=o=>`<svg viewBox="0 0 200 200" aria-hidden="true"><ellipse cx="100" cy="186" rx="76" ry="7" opacity=".16"/>${o}</svg>`;
const cubo=(x,c,l)=>`<rect x="${x}" y="-20" width="32" height="40" rx="8" fill="${c}"/><rect x="${x+4}" y="-15" width="24" height="7" rx="3" fill="${l}"/>`;
const DES={
 espeteiro:des(`<path d="M34 128h132l-16 34q-4 10 -14 10h-72q-10 0 -14 -10z" fill="#3b2a26"/><path d="M34 128h132l-4 10h-124z" fill="#5a423b"/><path d="M58 128q-4 -14 8 -26q0 12 8 14q2 -16 14 -26q0 16 10 24q4 -12 12 -18q0 14 8 18q6 -6 8 -12q10 14 4 26z" fill="#ff9f1c"/><path d="M78 128q0 -10 8 -16q4 8 10 8q4 -8 10 -12q6 10 4 20z" fill="#ffd95a"/><g transform="rotate(-9 100 62)"><g transform="translate(0 62)"><path d="M6 0h188" stroke="#d8b47a" stroke-width="7" stroke-linecap="round"/>${cubo(28,'#8a4028','#b5654a')}${cubo(64,'#f0d9a2','#fff1cd')}${cubo(100,'#8a4028','#b5654a')}${cubo(136,'#a3211f','#d9655c')}</g></g>`),
 bar:des(`<path d="M52 44h96l-13 128q-1 10 -11 10h-48q-10 0 -11 -10z" fill="#fff" stroke="#d9c6a3" stroke-width="3"/><path d="M56 74h88l-10 96q-1 8 -9 8h-50q-8 0 -9 -8z" fill="#ff9f2e"/><path d="M56 74h88l-1 12h-86z" fill="#ffc566"/><rect x="72" y="92" width="26" height="26" rx="5" fill="#fff" opacity=".6" transform="rotate(12 85 105)"/><rect x="104" y="112" width="24" height="24" rx="5" fill="#fff" opacity=".5" transform="rotate(-14 116 124)"/><path d="M112 110l16 -92h22" fill="none" stroke="#1f6b45" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="54" cy="46" r="26" fill="#ff9f1c"/><circle cx="54" cy="46" r="21" fill="#ffd27a"/><path d="M54 27v38M35 46h38M41 33l26 26M67 33l-26 26" stroke="#ff9f1c" stroke-width="3"/>`),
 caixa:des(`<path d="M74 22h52v52h-52z" fill="#fff" stroke="#d9c6a3" stroke-width="3"/><path d="M83 36h34M83 47h34M83 58h20" stroke="#b9a888" stroke-width="4" stroke-linecap="round"/><path d="M42 70h116l14 66h-144z" fill="#e9b949"/><path d="M42 70h116l3 12h-122z" fill="#ffdc85"/><rect x="56" y="88" width="50" height="24" rx="4" fill="#234b3a"/><path d="M64 100h26" stroke="#9fe3b8" stroke-width="5" stroke-linecap="round"/><g fill="#6b3420"><rect x="116" y="88" width="12" height="10" rx="3"/><rect x="133" y="88" width="12" height="10" rx="3"/><rect x="117" y="103" width="12" height="10" rx="3"/><rect x="135" y="103" width="12" height="10" rx="3"/><rect x="58" y="119" width="88" height="9" rx="3"/></g><rect x="22" y="136" width="156" height="44" rx="7" fill="#8a4a2e"/><rect x="32" y="145" width="136" height="26" rx="4" fill="#6b3420"/><circle cx="100" cy="158" r="7" fill="#ffc23d"/>`),
 gerente:des(`<rect x="42" y="30" width="116" height="152" rx="12" fill="#8a4a2e"/><rect x="53" y="46" width="94" height="124" rx="5" fill="#fff"/><rect x="74" y="18" width="52" height="30" rx="8" fill="#ffc23d"/><circle cx="100" cy="28" r="5" fill="#8a4a2e"/>${[66,92,118].map(y=>`<rect x="63" y="${y}" width="18" height="18" rx="4" fill="#d9f0dd" stroke="#1f6b45" stroke-width="3"/><path d="M67 ${y+9}l4 5l8 -11" fill="none" stroke="#1f6b45" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><path d="M91 ${y+9}h44" stroke="#cbb995" stroke-width="6" stroke-linecap="round"/>`).join('')}<path d="M66 160v-9M82 160v-14M98 160v-8M114 160v-15M130 160v-12" stroke="#c72b2e" stroke-width="8"/>`),
 despacho:des(`<path d="M62 62q0 -40 38 -40t38 40" fill="none" stroke="#a5713a" stroke-width="8"/><path d="M38 58h124l9 122h-142z" fill="#d99a52"/><path d="M38 58h124l1 15h-126z" fill="#eebd7c"/><path d="M162 58l9 122h-26l-6 -122z" fill="#bd7f3c"/><g transform="translate(58 88) scale(.4)">${lanche(['carne','mussarela','alface']).replace(/^<svg[^>]*>|<\/svg>$/g,'')}</g><path d="M80 58h40v18l-20 -7l-20 7z" fill="#c72b2e"/>`),
 cozinha:des(`${[[58,40,-9],[74,24,-4],[90,34,2],[106,20,3],[122,32,7],[136,46,12]].map(([x,y,r])=>`<rect x="${x}" y="${y}" width="13" height="96" rx="3" fill="#ffc94a" transform="rotate(${r} ${x+6} 130)"/><rect x="${x+2}" y="${y+2}" width="4" height="80" rx="2" fill="#ffe49a" transform="rotate(${r} ${x+6} 130)"/>`).join('')}<path d="M44 88q56 26 112 0l-13 88q-1 8 -9 8h-68q-8 0 -9 -8z" fill="#c72b2e"/><path d="M44 88q56 26 112 0l-2 14q-54 24 -108 0z" fill="#f2d742"/>`)
};
const roda=x=>`<circle cx="${x}" cy="152" r="27" fill="#3b2a26"/><circle cx="${x}" cy="152" r="15" fill="#e9dfce"/><circle cx="${x}" cy="152" r="5" fill="#3b2a26"/>`;
DES.delivery=des(`${roda(44)}${roda(156)}<path d="M156 152l-20 -76h-16" fill="none" stroke="#5a423b" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/><path d="M34 122q8 -20 34 -20h44l22 -14l12 30q-26 6 -34 34h-40q-4 -26 -38 -30z" fill="#e9b949"/><path d="M62 102h46l-6 -12h-40z" fill="#3b2a26"/><circle cx="142" cy="92" r="9" fill="#fff1cd" stroke="#5a423b" stroke-width="3"/><rect x="14" y="34" width="66" height="62" rx="8" fill="#c72b2e"/><rect x="14" y="34" width="66" height="16" rx="8" fill="#e2585a"/><g transform="translate(27 52) scale(.2)">${lanche(['carne','mussarela','alface']).replace(/^<svg[^>]*>|<\/svg>$/g,'')}</g>`);
for(const k in TREINOS){const t=TREINOS[k];t.d=DES[k]||lanche(t.k);if(DES[k])t.f.forEach(f=>f.des=DES[k])}

// Treinos que mostram o botão "Cola do cardápio".
const COM_COLA=['garcom','caixa'];
const nomeTreino=k=>TREINOS[k]?.n||k;

// Os da segunda linha são usados por faixas.js.
export { TREINOS, B, NOME, PROMO, COLA, COM_COLA, lanche, reais, nomeTreino,
  DES, q, ordem, monta, linhaCard, passos, fala };
