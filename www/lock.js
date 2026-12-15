// Bloqueio por PIN e biometria — RESERVADO para a próxima etapa.
//
// O app.js já chama Lock.init() antes de mostrar as notas. Quando o bloqueio
// for implementado, é só trocar o corpo desta função, sem mexer no resto:
//  - Web e Windows: PIN (hash guardado no aparelho) + WebAuthn / Windows Hello.
//  - Android: PIN + biometria do aparelho (plugin do Capacitor).
// Retorne uma Promise que só resolve depois que o usuário desbloquear.
export const Lock = {
  async init() {
    return true; // sem bloqueio por enquanto
  },
};
