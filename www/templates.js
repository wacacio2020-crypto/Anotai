// Modelos de nota. Cada modelo cria uma nota nova já com a estrutura pronta.
const ZW = '​';
const todo = (t = ZW) => `<div class="todo"><input type="checkbox" contenteditable="false"><span class="tx">${t}</span></div>`;
const hoje = () => new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });

export const TEMPLATES = [
  {
    id: 'reuniao', emoji: '👥', nome: 'Reunião', cor: '#1e88e5',
    titulo: () => 'Reunião · ' + hoje(),
    tags: ['reunião'],
    html: () => `<h2>Participantes</h2><div><br></div><h2>Pauta</h2><ul><li><br></li></ul><h2>Decisões</h2><ul><li><br></li></ul><h2>Próximos passos</h2>${todo()}${todo()}`,
  },
  {
    id: 'compras', emoji: '🛒', nome: 'Lista de compras', cor: '#00a82d',
    titulo: () => 'Lista de compras',
    tags: ['compras'],
    html: () => `<h2>Mercado</h2>${todo()}${todo()}${todo()}<h2>Farmácia</h2>${todo()}<h2>Outros</h2>${todo()}`,
  },
  {
    id: 'diario', emoji: '📔', nome: 'Diário', cor: '#e91e63',
    titulo: () => 'Diário · ' + hoje(),
    tags: ['diário'],
    html: () => `<h2>Como foi o dia</h2><div><br></div><h2>Três coisas boas</h2><ol><li><br></li><li><br></li><li><br></li></ol><h2>Para melhorar amanhã</h2><div><br></div>`,
  },
  {
    id: 'semana', emoji: '🗓️', nome: 'Planejamento da semana', cor: '#ff6b35',
    titulo: () => 'Semana de ' + hoje(),
    tags: ['planejamento'],
    html: () => ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Fim de semana'].map((d) => `<h2>${d}</h2>${todo()}${todo()}`).join(''),
  },
  {
    id: 'estudo', emoji: '🎓', nome: 'Estudo', cor: '#8e24aa',
    titulo: () => 'Estudo · ' + hoje(),
    tags: ['estudo'],
    html: () => `<h2>Tema</h2><div><br></div><h2>Pontos principais</h2><ul><li><br></li></ul><h2>Dúvidas</h2><ul><li><br></li></ul><h2>Resumo</h2><blockquote>Escreva aqui, com as suas palavras.</blockquote>`,
  },
  {
    id: 'receita', emoji: '🍳', nome: 'Receita', cor: '#f9a825',
    titulo: () => 'Receita',
    tags: ['receita'],
    html: () => `<h2>Ingredientes</h2>${todo()}${todo()}${todo()}<h2>Modo de preparo</h2><ol><li><br></li><li><br></li></ol><h2>Observações</h2><div><br></div>`,
  },
  {
    id: 'projeto', emoji: '🚀', nome: 'Projeto', cor: '#00acc1',
    titulo: () => 'Projeto',
    tags: ['projeto'],
    html: () => `<h2>Objetivo</h2><div><br></div><h2>Etapas</h2>${todo()}${todo()}${todo()}<h2>Prazo</h2><div><br></div><h2>Anotações</h2><div><br></div>`,
  },
  {
    id: 'vazia', emoji: '📝', nome: 'Nota em branco', cor: '#607d8b',
    titulo: () => '',
    tags: [],
    html: () => '',
  },
];
