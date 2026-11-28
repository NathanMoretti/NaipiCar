"""Regras de negócio da reserva, usadas pelo site do cliente e pelo painel do administrador.

Ficam num lugar só para que uma reserva feita no balcão siga as mesmas regras de uma reserva
feita pelo site (período livre, datas válidas, veículo disponível). As poucas diferenças entre
os dois caminhos estão explicadas em criar_reserva().
"""
from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from .models import Reserva, Veiculo

Status = Reserva.Status

# RN06: pelo site, a retirada precisa ser marcada com pelo menos este número de dias de antecedência
ANTECEDENCIA_MINIMA_DIAS = 1


class ReservaInvalida(Exception):
    """A reserva não pode ser criada; a mensagem explica o motivo para quem está usando o sistema."""


def periodo_ocupado(veiculo, retirada, devolucao):
    """True se o veículo já tem reserva (não cancelada) que encosta no período (RN03)."""
    return (
        Reserva.objects.filter(veiculo=veiculo, data_retirada__lte=devolucao, data_devolucao__gte=retirada)
        .exclude(status=Status.CANCELADA)
        .exists()
    )


def reserva_em_andamento(cliente):
    """Reserva do cliente que ainda está "valendo" (RN07), ou None.

    Conta a reserva pendente que ainda não passou e a confirmada que ainda não foi concluída,
    inclusive a atrasada (o carro ainda não voltou).
    """
    hoje = timezone.localdate()
    return (
        Reserva.objects.filter(cliente=cliente)
        .filter(Q(status=Status.CONFIRMADA) | Q(status=Status.PENDENTE, data_devolucao__gte=hoje))
        .order_by("data_retirada")
        .first()
    )


def primeira_retirada_pelo_site():
    """Data mais próxima que o cliente pode escolher para a retirada no site (RN06)."""
    return timezone.localdate() + timedelta(days=ANTECEDENCIA_MINIMA_DIAS)


def criar_reserva(veiculo_id, cliente, retirada, devolucao, status=Status.PENDENTE, *,
                  no_balcao=False, valor_total=None):
    """Valida as regras e grava a reserva. Levanta ReservaInvalida se algo impedir.

    Pelo site (no_balcao=False) valem também:
      - RN06: a retirada precisa ter antecedência mínima (ANTECEDENCIA_MINIMA_DIAS);
      - RN07: o cliente só pode ter uma reserva em andamento por vez.
    No balcão (no_balcao=True, reserva criada pelo administrador) o cliente está presente:
      - a retirada pode ser hoje;
      - pode haver mais de um veículo (a RN07 manda esses casos para a locadora);
      - RN11: o administrador pode informar o valor total; sem isso, vale o valor calculado.

    Verificar o período e gravar a reserva acontecem "de uma vez só": o select_for_update()
    trava a linha do veículo (e, pelo site, a do cliente) até o fim da transação. Se duas
    reservas forem pedidas ao mesmo tempo, a segunda espera a primeira terminar e já a enxerga.
    """
    dias = (devolucao - retirada).days
    hoje = timezone.localdate()

    with transaction.atomic():
        veiculo = Veiculo.objects.select_for_update().get(id=veiculo_id)

        if not veiculo.disponivel:
            raise ReservaInvalida("Este veículo está indisponível no momento.")
        if not veiculo.diaria:
            raise ReservaInvalida("Este veículo ainda não tem diária cadastrada.")
        if retirada < hoje:
            raise ReservaInvalida("A data de retirada não pode ser no passado.")
        if not no_balcao and retirada < primeira_retirada_pelo_site():
            raise ReservaInvalida(
                f"Pelo site, a retirada precisa ser marcada com pelo menos {ANTECEDENCIA_MINIMA_DIAS} "
                f"dia{'s' if ANTECEDENCIA_MINIMA_DIAS > 1 else ''} de antecedência. "
                "Para retirar hoje, fale com a locadora.")
        if dias <= 0:
            raise ReservaInvalida("A data de devolução deve ser posterior à data de retirada.")
        if periodo_ocupado(veiculo, retirada, devolucao):
            raise ReservaInvalida("Este veículo já está reservado nesse período.")
        if not no_balcao:
            get_user_model().objects.select_for_update().get(pk=cliente.pk)  # uma reserva por vez, mesmo com 2 cliques
            atual = reserva_em_andamento(cliente)
            if atual:
                raise ReservaInvalida(
                    f"Você já tem uma reserva em andamento (RES-{atual.id:04d}). Cada cliente pode reservar "
                    "um veículo por vez; para mais de um veículo, entre em contato com a locadora.")

        calculado = dias * veiculo.diaria
        if valor_total is None:
            valor_total = calculado
        elif valor_total < 0:
            raise ReservaInvalida("O valor total não pode ser negativo.")

        return Reserva.objects.create(
            veiculo=veiculo,
            cliente=cliente,
            nome_cliente=cliente.full_name,
            email_cliente=cliente.email,
            data_retirada=retirada,
            data_devolucao=devolucao,
            valor_total=Decimal(valor_total),
            status=status,
        )
