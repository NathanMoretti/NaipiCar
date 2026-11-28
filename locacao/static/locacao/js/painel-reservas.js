/* Script de painel/reservas.html (usa as funções de painel.js) */
// Painel lateral com os detalhes da reserva
(function () {
    var $ = Painel.$;
    var ROTULOS = { "Pendente": "Em análise", "Confirmada": "Reservado", "Concluída": "Concluído", "Cancelada": "Cancelado" };

    function preencher(d) {
        $("p-codigo").textContent = d.codigo;
        $("p-cliente").textContent = d.cliente;
        $("p-cpf").textContent = d.cpf;
        $("p-email").textContent = d.email;
        $("p-veiculo").textContent = d.veiculo;
        $("p-detalhe-veiculo").textContent = d.detalheVeiculo;
        $("p-retirada").textContent = d.retirada;
        $("p-devolucao").textContent = d.devolucao;
        $("p-dias").textContent = d.dias;
        $("p-total").textContent = d.total;
        $("p-diaria").textContent = d.diaria;

        var badge = $("p-badge");
        badge.textContent = d.rotulo;
        badge.className = "badge " + d.classe;

        var img = $("p-img");
        if (d.img) { img.src = d.img; img.hidden = false; } else { img.hidden = true; }

        // Só aparecem as situações para as quais esta reserva pode avançar
        var select = $("p-status");
        select.innerHTML = "";
        d.opcoes.split("|").forEach(function (valor) {
            var op = document.createElement("option");
            op.value = valor;
            op.textContent = ROTULOS[valor] || valor;
            if (valor === d.status) op.selected = true;
            select.appendChild(op);
        });
        var final = d.opcoes.split("|").length === 1;
        select.disabled = final;
        $("p-salvar").hidden = final;
        $("p-nota").textContent = final
            ? "Esta reserva já foi finalizada e não pode mais ser alterada."
            : (d.rotulo === "Atrasado" ? "Esta reserva está atrasada. Marque como Concluído quando o veículo for devolvido." : "");
        $("p-form").action = d.url;
    }

    Painel.painelLateral(document.querySelectorAll("tbody tr[data-codigo]"), preencher);

    // Cancelar a reserva pede confirmação
    $("p-form").addEventListener("submit", function (e) {
        if ($("p-status").value === "Cancelada" && !confirm("Cancelar esta reserva? Essa ação não pode ser desfeita.")) e.preventDefault();
    });

    Painel.enviarAoMudar(["f-situacao", "f-periodo"]);
})();

// Pop-up "Nova reserva"
(function () {
    var modal = document.getElementById("modal-nova");
    var diarias = JSON.parse(document.getElementById("dados-diarias").textContent);
    var $ = Painel.$, reais = Painel.reais;
    var cliente = $("id_cliente"), veiculo = $("id_veiculo");
    var retirada = $("id_data_retirada"), devolucao = $("id_data_devolucao");
    var valor = $("id_valor_total");

    // Valor calculado: diárias × diária do veículo (null enquanto faltar veículo ou datas válidas)
    function calcular() {
        var diaria = diarias[veiculo.value];
        var d1 = retirada.value && new Date(retirada.value + "T00:00:00");
        var d2 = devolucao.value && new Date(devolucao.value + "T00:00:00");
        var dias = d1 && d2 ? Math.round((d2 - d1) / 86400000) : 0;
        return { diaria: diaria, dias: dias, datas: !!(d1 && d2), total: diaria && dias > 0 ? dias * diaria : null };
    }

    // Prévia do valor. O campo "Valor total" acompanha o cálculo até o administrador digitar
    // outro valor (RN11); o servidor confere tudo ao salvar.
    function atualizarResumo() {
        var c = calcular();
        if (!valor.dataset.editado) valor.value = c.total === null ? "" : c.total.toFixed(2);
        if (c.total === null) {
            $("n-dias").textContent = c.dias < 0 || (c.datas && c.dias === 0)
                ? "A devolução deve ser depois da retirada" : "Escolha o veículo e as datas";
            $("n-total").textContent = reais(0);
            return;
        }
        var ajustado = valor.dataset.editado && valor.value !== "" && Number(valor.value) !== c.total;
        $("n-dias").textContent = c.dias + " diária" + (c.dias > 1 ? "s" : "") + " × " + reais(c.diaria)
            + (ajustado ? " · valor ajustado (calculado: " + reais(c.total) + ")" : "");
        $("n-total").textContent = reais(ajustado ? Number(valor.value) : c.total);
    }

    valor.addEventListener("input", function () {
        valor.dataset.editado = valor.value !== "" ? "1" : "";
        atualizarResumo();
    });

    // Filtro da lista de clientes (nome, CPF ou e-mail)
    $("n-busca").addEventListener("input", function () {
        var termo = this.value.trim().toLowerCase();
        Array.prototype.forEach.call(cliente.options, function (op) {
            if (!op.value) return;
            op.hidden = termo && op.textContent.toLowerCase().indexOf(termo) === -1;
        });
        var visiveis = Array.prototype.filter.call(cliente.options, function (op) { return op.value && !op.hidden; });
        if (visiveis.length === 1) cliente.value = visiveis[0].value;
    });

    retirada.addEventListener("change", function () {
        if (retirada.value) devolucao.min = retirada.value;
        atualizarResumo();
    });
    [veiculo, devolucao].forEach(function (el) { el.addEventListener("change", atualizarResumo); });

    $("btn-nova").addEventListener("click", function () { modal.showModal(); });
    Painel.ligarModal(modal, ["n-fechar", "n-cancelar"]);

    // Voltando do servidor com erro: um valor diferente do calculado foi digitado pelo administrador
    var inicial = calcular();
    if (valor.value !== "" && (inicial.total === null || Number(valor.value) !== inicial.total)) valor.dataset.editado = "1";
    atualizarResumo();
    Painel.abrirSeTemErro(modal);
})();
