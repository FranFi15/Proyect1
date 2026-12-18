import asyncHandler from 'express-async-handler';
import moment from 'moment-timezone';
import mongoose from 'mongoose';
import getModels from '../utils/getModels.js';
import { fulfillApprovedPayment, resolveTicketCart } from '../services/paymentFulfillment.js';
import { enrollUserInFixedPlan, findClassesForFixedPlan } from '../services/fixedPlanEnrollment.js';
import { decrementStoreItemStock, generateOrderCode } from '../services/storeFulfillment.js';
import { sendSingleNotification } from './notificationController.js';

const CURRENCY_BY_COUNTRY = {
    Argentina: 'ARS',
    Brasil: 'BRL',
    Mexico: 'MXN',
    Chile: 'CLP',
    Uruguay: 'UYU',
    Colombia: 'COP',
    Peru: 'PEN',
};

const getGymDayBounds = (tz, dateInput) => {
    const timeZone = tz || 'America/Argentina/Buenos_Aires';
    const m = dateInput
        ? moment.tz(dateInput, timeZone)
        : moment.tz(timeZone);
    return {
        dayStr: m.format('YYYY-MM-DD'),
        start: m.clone().startOf('day').toDate(),
        end: m.clone().endOf('day').toDate(),
    };
};

const getMonthBounds = (tz) => {
    const timeZone = tz || 'America/Argentina/Buenos_Aires';
    const m = moment.tz(timeZone);
    return {
        start: m.clone().startOf('month').toDate(),
        end: m.clone().endOf('month').toDate(),
    };
};

const isDiscountValidNow = (discount, now = new Date()) => {
    if (!discount?.isActive) return false;
    if (discount.validFrom && new Date(discount.validFrom) > now) return false;
    if (discount.validTo && new Date(discount.validTo) < now) return false;
    return true;
};

const computeDiscountAmount = (subtotal, { discount, discountPercent, discountAmount }) => {
    const base = Math.max(0, Number(subtotal) || 0);
    if (discount && isDiscountValidNow(discount)) {
        if (discount.type === 'percent') {
            return Math.min(base, Math.round(base * (Number(discount.value) / 100) * 100) / 100);
        }
        return Math.min(base, Number(discount.value) || 0);
    }
    if (discountPercent != null && discountPercent !== '') {
        const pct = Math.min(100, Math.max(0, Number(discountPercent) || 0));
        return Math.min(base, Math.round(base * (pct / 100) * 100) / 100);
    }
    if (discountAmount != null && discountAmount !== '') {
        return Math.min(base, Math.max(0, Number(discountAmount) || 0));
    }
    return 0;
};

const notVoided = { $or: [{ voidedAt: null }, { voidedAt: { $exists: false } }] };

const parseObjectId = (raw) => {
    if (!raw || raw === 'all') return null;
    try {
        return new mongoose.Types.ObjectId(String(raw));
    } catch (_e) {
        return null;
    }
};

const withSucursal = (match, sucursalId) => {
    if (!sucursalId) return match;
    return { ...match, sucursal: sucursalId };
};

const emptyMethodTotals = () => ({ efectivo: 0, transfer: 0, mercadopago: 0 });

const buildCierreSnapshot = async ({ Transaction, Gasto, bounds, sucursalId }) => {
    const paymentMatch = withSucursal({
        type: 'payment',
        createdAt: { $gte: bounds.start, $lte: bounds.end },
        ...notVoided,
    }, sucursalId);
    const gastoMatch = withSucursal({ spentAt: { $gte: bounds.start, $lte: bounds.end } }, sucursalId);

    const [methodAgg, gastosAgg] = await Promise.all([
        Transaction.aggregate([
            { $match: paymentMatch },
            { $group: { _id: '$method', total: { $sum: '$amount' } } },
        ]),
        Gasto.aggregate([
            { $match: gastoMatch },
            { $group: { _id: '$method', total: { $sum: '$amount' } } },
        ]),
    ]);

    const ingresosByMethod = emptyMethodTotals();
    let ingresosTotal = 0;
    for (const row of methodAgg) {
        const amount = Number(row.total) || 0;
        ingresosTotal += amount;
        if (ingresosByMethod[row._id] != null) ingresosByMethod[row._id] += amount;
    }

    const gastosByMethod = emptyMethodTotals();
    let gastosTotal = 0;
    for (const row of gastosAgg) {
        const amount = Number(row.total) || 0;
        gastosTotal += amount;
        if (gastosByMethod[row._id] != null) gastosByMethod[row._id] += amount;
    }

    const gastosEfectivo = gastosByMethod.efectivo;
    const expectedEfectivo = Math.round((ingresosByMethod.efectivo - gastosEfectivo) * 100) / 100;
    const neto = Math.round((ingresosTotal - gastosTotal) * 100) / 100;

    return {
        ingresosByMethod,
        ingresosTotal: Math.round(ingresosTotal * 100) / 100,
        gastosByMethod,
        gastosEfectivo,
        gastosTotal: Math.round(gastosTotal * 100) / 100,
        expectedEfectivo,
        neto,
    };
};


// GET /api/caja/dashboard
const getCajaDashboard = asyncHandler(async (req, res) => {
    const {
        Transaction, PaymentRequest, StoreOrder, User, Settings, Gasto, Sucursal, CajaCierre,
    } = getModels(req.gymDBConnection);
    const tz = req.gymTimezone || 'America/Argentina/Buenos_Aires';
    const currency = CURRENCY_BY_COUNTRY[req.gymPais] || 'ARS';
    const sucursalId = parseObjectId(req.query.sucursal);

    const todayBounds = getGymDayBounds(tz);
    const monthBounds = getMonthBounds(tz);

    let from = req.query.from
        ? moment.tz(req.query.from, tz).startOf('day').toDate()
        : monthBounds.start;
    let to = req.query.to
        ? moment.tz(req.query.to, tz).endOf('day').toDate()
        : todayBounds.end;
    if (Number.isNaN(from.getTime())) from = monthBounds.start;
    if (Number.isNaN(to.getTime())) to = todayBounds.end;

    const sumField = async (Model, match) => {
        const rows = await Model.aggregate([
            { $match: match },
            { $group: { _id: null, total: { $sum: '$amount' } } },
        ]);
        return rows[0]?.total || 0;
    };

    const paymentRange = withSucursal({ type: 'payment', createdAt: { $gte: from, $lte: to }, ...notVoided }, sucursalId);
    const paymentToday = withSucursal({ type: 'payment', createdAt: { $gte: todayBounds.start, $lte: todayBounds.end }, ...notVoided }, sucursalId);
    const paymentMonth = withSucursal({ type: 'payment', createdAt: { $gte: monthBounds.start, $lte: monthBounds.end }, ...notVoided }, sucursalId);
    const gastoRange = withSucursal({ spentAt: { $gte: from, $lte: to } }, sucursalId);
    const gastoToday = withSucursal({ spentAt: { $gte: todayBounds.start, $lte: todayBounds.end } }, sucursalId);
    const gastoMonth = withSucursal({ spentAt: { $gte: monthBounds.start, $lte: monthBounds.end } }, sucursalId);

    const [rangeTotal, todaySum, monthSum, gastosRangeSum, gastosTodaySum, gastosMonthSum] = await Promise.all([
        sumField(Transaction, paymentRange),
        sumField(Transaction, paymentToday),
        sumField(Transaction, paymentMonth),
        sumField(Gasto, gastoRange),
        sumField(Gasto, gastoToday),
        sumField(Gasto, gastoMonth),
    ]);

    const prCollection = PaymentRequest.collection.name;

    const methodAgg = await Transaction.aggregate([
        {
            $match: paymentRange,
        },
        {
            $lookup: {
                from: prCollection,
                localField: 'paymentRequestId',
                foreignField: '_id',
                as: '_pr',
            },
        },
        {
            $addFields: {
                _prMethod: { $arrayElemAt: ['$_pr.method', 0] },
                _desc: { $toLower: { $ifNull: ['$description', ''] } },
            },
        },
        {
            $addFields: {
                resolvedMethod: {
                    $switch: {
                        branches: [
                            {
                                case: { $in: ['$method', ['efectivo', 'transfer', 'mercadopago']] },
                                then: '$method',
                            },
                            {
                                case: { $eq: ['$_prMethod', 'mercadopago'] },
                                then: 'mercadopago',
                            },
                            {
                                case: { $eq: ['$_prMethod', 'transfer'] },
                                then: 'transfer',
                            },
                            {
                                case: {
                                    $regexMatch: {
                                        input: '$_desc',
                                        regex: 'mercado\\s*pago',
                                    },
                                },
                                then: 'mercadopago',
                            },
                            {
                                case: {
                                    $regexMatch: {
                                        input: '$_desc',
                                        regex: 'transferencia',
                                    },
                                },
                                then: 'transfer',
                            },
                        ],
                        default: null,
                    },
                },
            },
        },
        { $match: { resolvedMethod: { $in: ['efectivo', 'transfer', 'mercadopago'] } } },
        { $group: { _id: '$resolvedMethod', total: { $sum: '$amount' } } },
    ]);
    const byMethod = { efectivo: 0, transfer: 0, mercadopago: 0 };
    for (const row of methodAgg) {
        if (byMethod[row._id] != null) {
            byMethod[row._id] += row.total || 0;
        }
    }

    // Fallback: approved MP tickets in range (covers older payments without method set)
    if (byMethod.mercadopago === 0) {
        const mpTicketAgg = await PaymentRequest.aggregate([
            {
                $match: {
                    method: 'mercadopago',
                    status: 'approved',
                    $or: [
                        { reviewedAt: { $gte: from, $lte: to } },
                        {
                            reviewedAt: null,
                            updatedAt: { $gte: from, $lte: to },
                        },
                    ],
                },
            },
            { $group: { _id: null, total: { $sum: '$amountTransferred' } } },
        ]);
        if (mpTicketAgg[0]?.total) {
            byMethod.mercadopago = mpTicketAgg[0].total;
        }
    }

    const sourceAgg = await Transaction.aggregate([
        { $match: paymentRange },
        { $group: { _id: '$source', total: { $sum: '$amount' } } },
    ]);
    const bySource = { packs: 0, store: 0, account: 0, caja: 0, billing: 0 };
    for (const row of sourceAgg) {
        const sourceKey = row._id === 'pack' ? 'packs'
            : (row._id === 'caja' ? 'caja'
                : (row._id === 'store' ? 'store'
                    : (row._id === 'account' ? 'account' : 'billing')));
        bySource[sourceKey] = (bySource[sourceKey] || 0) + (row.total || 0);
    }

    const gastosCatAgg = await Gasto.aggregate([
        { $match: gastoRange },
        { $group: { _id: '$category', total: { $sum: '$amount' } } },
    ]);
    const gastosByCategory = {};
    for (const row of gastosCatAgg) {
        gastosByCategory[row._id || 'otros'] = row.total || 0;
    }

    const payments = await Transaction.find(paymentRange)
        .populate('user', 'nombre apellido')
        .populate('discountId', 'name type value')
        .populate('sucursal', 'nombre')
        .sort({ createdAt: -1 })
        .limit(200)
        .lean();

    const gastosList = await Gasto.find(gastoRange)
        .populate('createdBy', 'nombre apellido')
        .populate('sucursal', 'nombre')
        .sort({ spentAt: -1 })
        .limit(200)
        .lean();

    const pendingTickets = await PaymentRequest.find({ status: 'pending' })
        .populate('user', 'nombre apellido email dni')
        .populate({ path: 'package', populate: { path: 'tipoClase', select: 'nombre' } })
        .populate({ path: 'items.package', populate: { path: 'tipoClase', select: 'nombre' } })
        .sort({ createdAt: 1 })
        .lean();

    const pendingStore = await StoreOrder.find({ status: 'pending' })
        .populate('user', 'nombre apellido')
        .sort({ createdAt: 1 })
        .lean();

    const pendingTransfers = pendingTickets.filter((t) => t.method !== 'mercadopago');
    const pendingMp = pendingTickets.filter((t) => t.method === 'mercadopago');

    const sumPending = (list, field = 'amountTransferred') =>
        list.reduce((s, i) => s + (Number(i[field]) || 0), 0);

    const debtStats = await User.aggregate([
        { $match: { roles: 'cliente', balance: { $lt: 0 } } },
        { $group: { _id: null, totalDebt: { $sum: '$balance' }, debtorCount: { $sum: 1 } } },
    ]);
    const totalDebt = debtStats.length > 0 ? Math.abs(debtStats[0].totalDebt) : 0;
    const debtorCount = debtStats.length > 0 ? debtStats[0].debtorCount : 0;

    const creditStats = await User.aggregate([
        { $match: { roles: 'cliente', balance: { $gt: 0 } } },
        { $group: { _id: null, totalCredit: { $sum: '$balance' }, creditCount: { $sum: 1 } } },
    ]);
    const totalCredit = creditStats.length > 0 ? creditStats[0].totalCredit : 0;
    const creditCount = creditStats.length > 0 ? creditStats[0].creditCount : 0;

    const recentMp = await PaymentRequest.find({
        method: 'mercadopago',
        status: 'approved',
        reviewedAt: { $gte: from, $lte: to },
    })
        .populate('user', 'nombre apellido')
        .sort({ reviewedAt: -1 })
        .limit(30)
        .lean();

    const settings = await Settings.findById('main_settings').select('mercadoPago.isLinked').lean();
    const sucursales = await Sucursal.find({}).select('nombre').sort({ nombre: 1 }).lean();
    const cierreDayStr = todayBounds.dayStr;
    const cierreQuery = { dayStr: cierreDayStr };
    if (sucursalId) cierreQuery.sucursal = sucursalId;
    else cierreQuery.$or = [{ sucursal: null }, { sucursal: { $exists: false } }];
    const cierreHoy = await CajaCierre.findOne(cierreQuery)
        .populate('closedBy', 'nombre apellido')
        .lean();

    res.json({
        currency,
        range: { from, to },
        filters: {
            sucursal: sucursalId ? String(sucursalId) : 'all',
        },
        sucursales: sucursales.map((s) => ({ _id: s._id, nombre: s.nombre })),
        totals: {
            range: rangeTotal,
            today: todaySum,
            month: monthSum,
            gastosRange: gastosRangeSum,
            gastosToday: gastosTodaySum,
            gastosMonth: gastosMonthSum,
            netRange: rangeTotal - gastosRangeSum,
            netToday: todaySum - gastosTodaySum,
            netMonth: monthSum - gastosMonthSum,
        },
        byMethod,
        bySource,
        gastosByCategory,
        pending: {
            transfers: {
                count: pendingTransfers.length,
                amount: sumPending(pendingTransfers),
                items: pendingTransfers,
            },
            mercadopago: {
                count: pendingMp.length,
                amount: sumPending(pendingMp),
                items: pendingMp,
            },
            store: {
                count: pendingStore.length,
                amount: sumPending(pendingStore),
                items: pendingStore,
            },
        },
        debt: { totalDebt, debtorCount },
        credit: { totalCredit, creditCount },
        movements: payments.map((p) => ({
            _id: p._id,
            date: p.createdAt,
            amount: p.amount,
            description: p.description,
            method: p.method,
            source: p.source,
            originalAmount: p.originalAmount,
            discountAmount: p.discountAmount,
            discount: p.discountId,
            clientName: p.user
                ? `${p.user.nombre || ''} ${p.user.apellido || ''}`.trim()
                : (p.guestName ? `${p.guestName} (visitante)` : '—'),
            guestName: p.guestName || '',
            userId: p.user?._id,
            receiptUrl: p.receiptUrl,
            sucursalId: p.sucursal?._id || p.sucursal || null,
            sucursalName: p.sucursal?.nombre || null,
            kind: 'ingreso',
        })),
        gastos: gastosList.map((g) => ({
            _id: g._id,
            date: g.spentAt || g.createdAt,
            amount: g.amount,
            name: g.name,
            category: g.category,
            method: g.method,
            notes: g.notes,
            spentAt: g.spentAt,
            sucursalId: g.sucursal?._id || g.sucursal || null,
            sucursalName: g.sucursal?.nombre || null,
            createdByName: g.createdBy
                ? `${g.createdBy.nombre || ''} ${g.createdBy.apellido || ''}`.trim()
                : '—',
            kind: 'gasto',
        })),
        recentMercadoPago: recentMp.map((t) => ({
            _id: t._id,
            date: t.reviewedAt || t.updatedAt,
            amount: t.amountTransferred,
            method: 'mercadopago',
            status: t.status,
            clientName: t.user ? `${t.user.nombre || ''} ${t.user.apellido || ''}`.trim() : '—',
            mpStatus: t.mpStatus,
        })),
        mercadoPagoLinked: !!settings?.mercadoPago?.isLinked,
        cierre: cierreHoy ? {
            _id: cierreHoy._id,
            dayStr: cierreHoy.dayStr,
            expectedEfectivo: cierreHoy.expectedEfectivo,
            countedEfectivo: cierreHoy.countedEfectivo,
            difference: cierreHoy.difference,
            ingresosByMethod: cierreHoy.ingresosByMethod || emptyMethodTotals(),
            ingresosTotal: cierreHoy.ingresosTotal,
            gastosByMethod: cierreHoy.gastosByMethod || {
                ...emptyMethodTotals(),
                efectivo: cierreHoy.gastosEfectivo || 0,
            },
            gastosEfectivo: cierreHoy.gastosEfectivo,
            gastosTotal: cierreHoy.gastosTotal,
            neto: Math.round(((cierreHoy.ingresosTotal || 0) - (cierreHoy.gastosTotal || 0)) * 100) / 100,
            notes: cierreHoy.notes,
            closedAt: cierreHoy.closedAt,
            closedByName: cierreHoy.closedBy
                ? `${cierreHoy.closedBy.nombre || ''} ${cierreHoy.closedBy.apellido || ''}`.trim()
                : '—',
        } : null,
    });
});

// POST /api/caja/sale
const createCajaSale = asyncHandler(async (req, res) => {
    const {
        User, PaymentPackage, Transaction, CreditLog, Notification, Discount, TipoClase, Clase,
    } = getModels(req.gymDBConnection);

    const {
        userId,
        items = [],
        freeAmount = 0,
        discountId,
        discountPercent,
        discountAmount,
        method = 'efectivo',
        description,
        payLater = false,
        customItem = null,
        customPrice = null,
        sucursalId = null,
        useCreditBalance = false,
    } = req.body;

    if (!userId) {
        res.status(400);
        throw new Error('Debes seleccionar un cliente.');
    }

    const isPayLater = Boolean(payLater);
    const allowedMethods = ['efectivo', 'transfer', 'mercadopago'];

    const user = await User.findById(userId);
    if (!user) {
        res.status(404);
        throw new Error('Cliente no encontrado.');
    }

    const cart = [];
    let dateOverrides = null;
    let horarioFijoPayload = null;

    for (const item of items) {
        if (!item?.packageId) continue;
        const pkg = await PaymentPackage.findById(item.packageId);
        if (!pkg || !pkg.isActive) {
            res.status(400);
            throw new Error(`Paquete no disponible: ${item.packageId}`);
        }
        cart.push({
            pkg,
            quantity: Math.max(1, Number(item.quantity) || 1),
        });
    }

    if (customItem && cart.length === 0) {
        const kind = customItem.kind;
        const listPrice = Math.max(0, Number(customItem.price) || 0);
        if (listPrice <= 0) {
            res.status(400);
            throw new Error('Indicá el precio de la venta personalizada.');
        }

        if (kind === 'credits') {
            const creditsAmount = Number(customItem.creditsAmount);
            if (!customItem.tipoClaseId || !Number.isFinite(creditsAmount) || creditsAmount <= 0) {
                res.status(400);
                throw new Error('Créditos personalizados requieren tipo de turno y cantidad positiva.');
            }
            const tipo = await TipoClase.findById(customItem.tipoClaseId).select('nombre');
            if (!tipo) {
                res.status(400);
                throw new Error('Tipo de turno no encontrado.');
            }
            cart.push({
                pkg: {
                    name: customItem.name?.trim()
                        || `Créditos ${tipo.nombre} x${creditsAmount}`,
                    price: listPrice,
                    tipoClase: customItem.tipoClaseId,
                    creditsAmount,
                    isPaseLibre: false,
                    isMembresia: false,
                },
                quantity: 1,
            });
        } else if (kind === 'pase' || kind === 'membresia') {
            const isPase = kind === 'pase';
            let durationDays = Math.max(0, Number(customItem.durationDays) || 0);
            const desde = customItem.desde ? new Date(`${customItem.desde}T12:00:00.000Z`) : null;
            const hasta = customItem.hasta ? new Date(`${customItem.hasta}T12:00:00.000Z`) : null;
            if (desde && hasta && !Number.isNaN(desde.getTime()) && !Number.isNaN(hasta.getTime())) {
                if (hasta < desde) {
                    res.status(400);
                    throw new Error('La fecha hasta debe ser posterior a desde.');
                }
                durationDays = Math.max(1, Math.round((hasta - desde) / (1000 * 60 * 60 * 24)));
                dateOverrides = {
                    kind,
                    desde: new Date(`${customItem.desde}T00:00:00.000Z`),
                    hasta: new Date(`${customItem.hasta}T23:59:59.999Z`),
                };
            }
            if (durationDays <= 0) {
                res.status(400);
                throw new Error(isPase
                    ? 'Indicá fechas o duración del acceso libre.'
                    : 'Indicá fechas o duración de la membresía.');
            }
            cart.push({
                pkg: {
                    name: customItem.name?.trim()
                        || (isPase ? `Acceso libre ${durationDays}d` : `Membresía ${durationDays}d`),
                    price: listPrice,
                    isPaseLibre: isPase,
                    isMembresia: !isPase,
                    durationDays,
                    creditsAmount: 0,
                },
                quantity: 1,
            });
        } else if (kind === 'horario_fijo') {
            const {
                tipoClaseId,
                diasDeSemana,
                horariosPorDia,
                fechaInicio,
                fechaFin,
                horaInicio,
                horaFin,
                name,
            } = customItem;
            const hasPerDay = Array.isArray(horariosPorDia) && horariosPorDia.length > 0;
            if (
                !tipoClaseId ||
                !fechaInicio ||
                (!hasPerDay && (!Array.isArray(diasDeSemana) || diasDeSemana.length === 0 || !horaInicio))
            ) {
                res.status(400);
                throw new Error('Completá tipo, días, fechas y horario del plan fijo.');
            }
            const tipo = await TipoClase.findById(tipoClaseId).select('nombre');
            if (!tipo) {
                res.status(400);
                throw new Error('Tipo de turno no encontrado.');
            }
            horarioFijoPayload = {
                tipoClaseId,
                diasDeSemana: hasPerDay ? horariosPorDia.map((h) => h.dia) : diasDeSemana,
                horariosPorDia: hasPerDay ? horariosPorDia : undefined,
                fechaInicio,
                fechaFin: fechaFin || fechaInicio,
                horaInicio: hasPerDay ? horariosPorDia[0].horaInicio : horaInicio,
                horaFin: hasPerDay ? (horariosPorDia[0].horaFin || horariosPorDia[0].horaInicio) : (horaFin || horaInicio),
            };
            const defaultName = hasPerDay
                ? `Horario fijo ${tipo.nombre} (${horariosPorDia.map((h) => `${h.dia.substring(0, 3)} ${h.horaInicio}`).join(', ')})`
                : `Horario fijo ${tipo.nombre} ${horaInicio}`;
            cart.push({
                pkg: {
                    name: name?.trim() || defaultName,
                    price: listPrice,
                    isPaseLibre: false,
                    isMembresia: false,
                    creditsAmount: 0,
                },
                quantity: 1,
            });
        } else {
            res.status(400);
            throw new Error('Tipo de venta personalizada inválido.');
        }
    }

    const free = isPayLater ? 0 : Math.max(0, Number(freeAmount) || 0);
    if (cart.length === 0 && free <= 0) {
        res.status(400);
        throw new Error('Agregá un paquete, una venta personalizada o un monto libre.');
    }

    if (isPayLater && cart.length === 0) {
        res.status(400);
        throw new Error('Paga luego solo aplica a ventas con paquetes o ítems personalizados.');
    }

    let catalogSubtotal = cart.reduce(
        (sum, e) => sum + Number(e.pkg.price) * e.quantity,
        0
    );

    if (customPrice != null && customPrice !== '' && cart.length === 1 && !customItem) {
        const override = Math.max(0, Number(customPrice));
        if (Number.isFinite(override) && override > 0) {
            catalogSubtotal = override;
            cart[0] = {
                ...cart[0],
                pkg: {
                    ...(typeof cart[0].pkg.toObject === 'function'
                        ? cart[0].pkg.toObject()
                        : cart[0].pkg),
                    price: override,
                },
            };
        }
    }

    if (cart.length === 0 && free > 0 && !String(description || '').trim()) {
        res.status(400);
        throw new Error('El abono libre necesita un nombre / descripción.');
    }

    let discountDoc = null;
    if (discountId) {
        discountDoc = await Discount.findById(discountId);
        if (!discountDoc || !isDiscountValidNow(discountDoc)) {
            res.status(400);
            throw new Error('El descuento seleccionado no está disponible.');
        }
    }

    const discountValue = computeDiscountAmount(catalogSubtotal, {
        discount: discountDoc,
        discountPercent,
        discountAmount,
    });

    const totalDue = Math.round((catalogSubtotal - discountValue) * 100) / 100;
    const availableCredit = Math.max(0, Number(user.balance) || 0);
    const wantsCredit = useCreditBalance === true
        || useCreditBalance === 'true'
        || useCreditBalance === 1
        || useCreditBalance === '1';
    const creditApplied = (!isPayLater && wantsCredit && cart.length > 0)
        ? Math.min(availableCredit, totalDue)
        : 0;
    const cashPaid = Math.round((totalDue - creditApplied + free) * 100) / 100;

    if (cashPaid < 0) {
        res.status(400);
        throw new Error('El monto a cobrar no es válido.');
    }
    // $0 is allowed when a package cart is fully covered by discount (or $0 list price).
    const isFullyDiscountedCart = cart.length > 0 && totalDue <= 0;
    if (cashPaid <= 0 && creditApplied <= 0 && !isFullyDiscountedCart) {
        res.status(400);
        throw new Error('El monto a cobrar debe ser mayor a 0.');
    }
    if (!isPayLater && cashPaid > 0 && !allowedMethods.includes(method)) {
        res.status(400);
        throw new Error('Método de pago inválido.');
    }

    const names = cart.map((e) => (e.quantity > 1 ? `${e.pkg.name} x${e.quantity}` : e.pkg.name));
    let desc = description?.trim();
    if (!desc) {
        if (isPayLater) {
            desc = `Caja (paga luego): ${names.join(', ')}`;
        } else if (names.length > 0 && free > 0) {
            desc = `Caja: ${names.join(', ')} + extra a favor $${free}`;
        } else if (names.length > 0) {
            desc = `Caja: ${names.join(', ')}`;
        } else {
            desc = 'Caja: abono / saldo a favor';
        }
        if (discountValue > 0) {
            desc += ` (dto. $${discountValue.toFixed(2)})`;
        }
        if (creditApplied > 0) {
            desc += ` (saldo a favor $${creditApplied.toFixed(2)})`;
        }
    }

    if (horarioFijoPayload) {
        const probe = horarioFijoPayload.horariosPorDia?.length
            ? await findClassesForFixedPlan({
                Clase,
                tipoClaseId: horarioFijoPayload.tipoClaseId,
                horariosPorDia: horarioFijoPayload.horariosPorDia,
                fechaInicio: horarioFijoPayload.fechaInicio,
                fechaFin: horarioFijoPayload.fechaFin,
            })
            : await Clase.find({
                tipoClase: horarioFijoPayload.tipoClaseId,
                diaDeSemana: { $in: horarioFijoPayload.diasDeSemana },
                horaInicio: horarioFijoPayload.horaInicio,
                fecha: {
                    $gte: new Date(`${horarioFijoPayload.fechaInicio}T00:00:00Z`),
                    $lte: new Date(`${horarioFijoPayload.fechaFin}T23:59:59Z`),
                },
                estado: 'activa',
            }).select('usuariosInscritos capacidad');
        if (probe.length === 0) {
            res.status(404);
            throw new Error('No se encontraron turnos activos que coincidan con los criterios del plan.');
        }
        const uid = user._id.toString();
        for (const classInstance of probe) {
            if (classInstance.usuariosInscritos.length >= classInstance.capacidad) {
                res.status(400);
                throw new Error('No se puede cobrar: algún turno del plan está lleno.');
            }
            if (classInstance.usuariosInscritos.some((id) => id.toString() === uid)) {
                res.status(400);
                throw new Error('El usuario ya está inscrito en alguno de esos turnos.');
            }
        }
    }

    const result = await fulfillApprovedPayment({
        models: { Transaction, CreditLog, Notification, User },
        user,
        packages: cart,
        amount: isPayLater ? totalDue : cashPaid,
        description: desc,
        createdBy: req.user._id,
        payLater: isPayLater,
        transactionMeta: {
            method: isPayLater
                ? 'deuda'
                : (cashPaid > 0 ? method : 'manual'),
            source: cart.length > 0 ? 'caja' : 'account',
            originalAmount: catalogSubtotal + free,
            discountAmount: discountValue,
            discountId: discountDoc?._id || null,
            sucursal: parseObjectId(sucursalId),
            creditApplied,
            freeAmount: free,
        },
    });

    let benefitMessage = result.benefitMessage || '';

    if (dateOverrides) {
        if (dateOverrides.kind === 'pase') {
            user.paseLibreDesde = dateOverrides.desde;
            user.paseLibreHasta = dateOverrides.hasta;
        } else {
            user.membresiaDesde = dateOverrides.desde;
            user.membresiaHasta = dateOverrides.hasta;
        }
        await user.save();
    }

    if (horarioFijoPayload) {
        try {
            const enrollResult = await enrollUserInFixedPlan({
                models: { Clase, TipoClase, Notification, User },
                user,
                ...horarioFijoPayload,
                gymTimezone: req.gymTimezone || 'America/Argentina/Buenos_Aires',
                notify: true,
            });
            benefitMessage = [benefitMessage, enrollResult.benefitMessage].filter(Boolean).join(' ');
        } catch (error) {
            res.status(error.statusCode || 500);
            throw new Error(
                `El cobro se registró, pero falló la inscripción al horario fijo: ${error.message}`
            );
        }
    }

    const appliedCredit = Number(result.creditApplied) || creditApplied;
    const paidCash = isPayLater ? 0 : (Number(result.cashPaid) >= 0 ? Number(result.cashPaid) : cashPaid);

    res.status(201).json({
        message: isPayLater
            ? 'Venta cargada como deuda al cliente.'
            : appliedCredit > 0 && paidCash <= 0
                ? 'Venta cubierta con saldo a favor.'
                : paidCash <= 0 && discountValue > 0
                    ? 'Venta gratuita por descuento. Paquete acreditado.'
                    : appliedCredit > 0
                        ? `Venta registrada. Cobrado $${paidCash.toFixed(2)} + $${appliedCredit.toFixed(2)} de saldo a favor.`
                        : 'Venta registrada en caja.',
        amountPaid: paidCash,
        amountCharged: totalDue,
        creditApplied: appliedCredit,
        payLater: isPayLater,
        discountAmount: discountValue,
        newBalance: user.balance,
        benefitMessage,
    });
});

// --- Discounts CRUD ---

const normalizeUserIdList = (raw) => {
    if (!Array.isArray(raw)) return [];
    return [...new Set(raw.map((id) => String(id)).filter(Boolean))];
};

/**
 * Keep Discount.assignedUsers and User.assignedDiscountId in sync.
 * A client can only be linked to one discount at a time.
 */
const syncDiscountAssignedUsers = async (User, Discount, discountId, nextUserIds) => {
    const next = normalizeUserIdList(nextUserIds);
    const discount = await Discount.findById(discountId);
    if (!discount) return null;

    const prev = (discount.assignedUsers || []).map((id) => id.toString());
    const removed = prev.filter((id) => !next.includes(id));

    if (removed.length) {
        await User.updateMany(
            { _id: { $in: removed }, assignedDiscountId: discountId },
            { $set: { assignedDiscountId: null } }
        );
    }

    if (next.length) {
        await Discount.updateMany(
            { _id: { $ne: discountId }, assignedUsers: { $in: next } },
            { $pull: { assignedUsers: { $in: next } } }
        );
        await User.updateMany(
            { _id: { $in: next } },
            { $set: { assignedDiscountId: discountId } }
        );
    }

    discount.assignedUsers = next;
    await discount.save();
    return discount;
};

const listDiscounts = asyncHandler(async (req, res) => {
    const { Discount } = getModels(req.gymDBConnection);
    const includeInactive = req.query.all === 'true';
    const filter = includeInactive ? {} : { isActive: true };
    const discounts = await Discount.find(filter)
        .populate('assignedUsers', 'nombre apellido email')
        .sort({ createdAt: -1 });
    res.json(discounts);
});

const createDiscount = asyncHandler(async (req, res) => {
    const { Discount, User } = getModels(req.gymDBConnection);
    const { name, type, value, validFrom, validTo, isActive, assignedUsers } = req.body;

    if (!name || !type || value == null) {
        res.status(400);
        throw new Error('Nombre, tipo y valor son obligatorios.');
    }
    if (!['percent', 'fixed'].includes(type)) {
        res.status(400);
        throw new Error('Tipo de descuento inválido.');
    }
    const numericValue = Number(value);
    if (Number.isNaN(numericValue) || numericValue < 0) {
        res.status(400);
        throw new Error('Valor de descuento inválido.');
    }
    if (type === 'percent' && numericValue > 100) {
        res.status(400);
        throw new Error('El porcentaje no puede superar 100.');
    }

    let discount = await Discount.create({
        name: String(name).trim(),
        type,
        value: numericValue,
        isActive: isActive !== false,
        validFrom: validFrom || null,
        validTo: validTo || null,
        assignedUsers: [],
    });

    if (assignedUsers !== undefined) {
        discount = await syncDiscountAssignedUsers(User, Discount, discount._id, assignedUsers);
    }

    const populated = await Discount.findById(discount._id)
        .populate('assignedUsers', 'nombre apellido email');
    res.status(201).json(populated);
});

const updateDiscount = asyncHandler(async (req, res) => {
    const { Discount, User } = getModels(req.gymDBConnection);
    const discount = await Discount.findById(req.params.id);
    if (!discount) {
        res.status(404);
        throw new Error('Descuento no encontrado.');
    }

    const { name, type, value, validFrom, validTo, isActive, assignedUsers } = req.body;
    if (name != null) discount.name = String(name).trim();
    if (type != null) {
        if (!['percent', 'fixed'].includes(type)) {
            res.status(400);
            throw new Error('Tipo de descuento inválido.');
        }
        discount.type = type;
    }
    if (value != null) {
        const numericValue = Number(value);
        if (Number.isNaN(numericValue) || numericValue < 0) {
            res.status(400);
            throw new Error('Valor de descuento inválido.');
        }
        discount.value = numericValue;
    }
    if (validFrom !== undefined) discount.validFrom = validFrom || null;
    if (validTo !== undefined) discount.validTo = validTo || null;
    if (isActive !== undefined) discount.isActive = !!isActive;

    await discount.save();

    if (assignedUsers !== undefined) {
        await syncDiscountAssignedUsers(User, Discount, discount._id, assignedUsers);
    }

    const populated = await Discount.findById(discount._id)
        .populate('assignedUsers', 'nombre apellido email');
    res.json(populated);
});

const deleteDiscount = asyncHandler(async (req, res) => {
    const { Discount, User } = getModels(req.gymDBConnection);
    const discount = await Discount.findById(req.params.id);
    if (!discount) {
        res.status(404);
        throw new Error('Descuento no encontrado.');
    }
    const linked = (discount.assignedUsers || []).map((id) => id.toString());
    if (linked.length) {
        await User.updateMany(
            { _id: { $in: linked }, assignedDiscountId: discount._id },
            { $set: { assignedDiscountId: null } }
        );
    }
    await discount.deleteOne();
    res.json({ message: 'Descuento eliminado.' });
});

const GASTO_CATEGORIES = ['alquiler', 'servicios', 'sueldos', 'insumos', 'mantenimiento', 'impuestos', 'otros'];

const createGasto = asyncHandler(async (req, res) => {
    const { Gasto } = getModels(req.gymDBConnection);
    const { name, amount, category = 'otros', method = 'efectivo', notes, spentAt, sucursalId } = req.body;

    if (!name || !String(name).trim()) {
        res.status(400);
        throw new Error('El gasto necesita un nombre.');
    }
    const numericAmount = Number(amount);
    if (Number.isNaN(numericAmount) || numericAmount <= 0) {
        res.status(400);
        throw new Error('El monto del gasto debe ser mayor a 0.');
    }
    if (!GASTO_CATEGORIES.includes(category)) {
        res.status(400);
        throw new Error('Categoría de gasto inválida.');
    }
    const allowedMethods = ['efectivo', 'transfer', 'mercadopago'];
    if (!allowedMethods.includes(method)) {
        res.status(400);
        throw new Error('Método de pago inválido.');
    }

    const gasto = await Gasto.create({
        name: String(name).trim(),
        amount: numericAmount,
        category,
        method,
        notes: notes ? String(notes).trim() : '',
        createdBy: req.user._id,
        spentAt: spentAt ? new Date(spentAt) : new Date(),
        sucursal: parseObjectId(sucursalId),
    });

    res.status(201).json({ message: 'Gasto registrado.', gasto });
});

const deleteGasto = asyncHandler(async (req, res) => {
    const { Gasto } = getModels(req.gymDBConnection);
    const gasto = await Gasto.findById(req.params.id);
    if (!gasto) {
        res.status(404);
        throw new Error('Gasto no encontrado.');
    }
    await gasto.deleteOne();
    res.json({ message: 'Gasto eliminado.' });
});

const updateGasto = asyncHandler(async (req, res) => {
    const { Gasto } = getModels(req.gymDBConnection);
    const gasto = await Gasto.findById(req.params.id);
    if (!gasto) {
        res.status(404);
        throw new Error('Gasto no encontrado.');
    }

    const { name, amount, category, method, notes, spentAt, sucursalId } = req.body;
    if (name != null) {
        if (!String(name).trim()) {
            res.status(400);
            throw new Error('El gasto necesita un nombre.');
        }
        gasto.name = String(name).trim();
    }
    if (amount != null) {
        const numericAmount = Number(amount);
        if (Number.isNaN(numericAmount) || numericAmount <= 0) {
            res.status(400);
            throw new Error('El monto del gasto debe ser mayor a 0.');
        }
        gasto.amount = numericAmount;
    }
    if (category != null) {
        if (!GASTO_CATEGORIES.includes(category)) {
            res.status(400);
            throw new Error('Categoría de gasto inválida.');
        }
        gasto.category = category;
    }
    if (method != null) {
        if (!['efectivo', 'transfer', 'mercadopago'].includes(method)) {
            res.status(400);
            throw new Error('Método de pago inválido.');
        }
        gasto.method = method;
    }
    if (notes !== undefined) gasto.notes = notes ? String(notes).trim() : '';
    if (spentAt !== undefined) gasto.spentAt = spentAt ? new Date(spentAt) : gasto.spentAt;
    if (sucursalId !== undefined) gasto.sucursal = parseObjectId(sucursalId);

    await gasto.save();
    res.json({ message: 'Gasto actualizado.', gasto });
});

// POST /api/caja/refunds — anula un ingreso (no revierte beneficios del paquete)
const refundCajaPayment = asyncHandler(async (req, res) => {
    const { Transaction, User } = getModels(req.gymDBConnection);
    const { transactionId, reason } = req.body;
    if (!transactionId) {
        res.status(400);
        throw new Error('Indicá la transacción a anular.');
    }

    const tx = await Transaction.findById(transactionId);
    if (!tx || tx.type !== 'payment') {
        res.status(404);
        throw new Error('Ingreso no encontrado.');
    }
    if (tx.voidedAt) {
        res.status(400);
        throw new Error('Este ingreso ya fue anulado.');
    }

    // Store sales are logged in caja without touching client balance.
    const isStoreSale = tx.source === 'store' || !!tx.storeOrderId;
    let user = null;
    if (tx.user) {
        user = await User.findById(tx.user);
        if (!user && !isStoreSale) {
            res.status(404);
            throw new Error('Cliente no encontrado.');
        }
        if (user && !isStoreSale) {
            user.balance = (Number(user.balance) || 0) - (Number(tx.amount) || 0);
            await user.save();
        }
    } else if (!isStoreSale) {
        res.status(400);
        throw new Error('No se puede anular este ingreso sin cliente asociado.');
    }

    tx.voidedAt = new Date();
    tx.voidedBy = req.user._id;
    tx.voidReason = reason ? String(reason).trim() : 'Anulado desde caja';
    await tx.save();

    res.json({
        message: isStoreSale
            ? 'Ingreso de tienda anulado en caja. El stock / pedido de tienda no se revierte automáticamente.'
            : 'Ingreso anulado. El saldo del cliente fue ajustado. Los beneficios del paquete no se revierten automáticamente.',
        transactionId: tx._id,
        newBalance: user ? user.balance : null,
    });
});

/**
 * In-person store sale from caja: catalog items (stock) and/or custom lines.
 * Buyer can be a registered client OR a walk-in guest (guestName).
 */
const createCajaStoreSale = asyncHandler(async (req, res) => {
    const { StoreItem, StoreOrder, Transaction, User, Notification } = getModels(req.gymDBConnection);
    const {
        userId,
        guestName,
        items = [],
        customItems = [],
        method = 'efectivo',
        sucursalId,
        description,
    } = req.body;

    const allowedMethods = ['efectivo', 'transfer', 'mercadopago', 'manual'];
    if (!allowedMethods.includes(method)) {
        res.status(400);
        throw new Error('Método de pago inválido.');
    }

    const guest = String(guestName || '').trim();
    let user = null;
    if (userId) {
        user = await User.findById(userId);
        if (!user) {
            res.status(404);
            throw new Error('Cliente no encontrado.');
        }
    } else if (!guest) {
        res.status(400);
        throw new Error('Seleccioná un cliente o escribí el nombre del visitante.');
    }

    const catalogLines = [];
    for (const raw of Array.isArray(items) ? items : []) {
        const storeItemId = raw.storeItemId || raw.storeItem || raw._id;
        if (!storeItemId) continue;
        const quantity = Math.max(1, Number(raw.quantity) || 1);
        const selectedOption = String(raw.selectedOption || '').trim();
        const item = await StoreItem.findById(storeItemId);
        if (!item || item.isActive === false) {
            res.status(404);
            throw new Error('Producto de tienda no encontrado o inactivo.');
        }
        catalogLines.push({
            storeItem: item._id,
            name: item.name,
            price: Number(item.price) || 0,
            quantity,
            selectedOption,
            itemDoc: item,
        });
    }

    const customLines = [];
    for (const raw of Array.isArray(customItems) ? customItems : []) {
        const name = String(raw.name || '').trim();
        const price = Math.max(0, Number(raw.price) || 0);
        const quantity = Math.max(1, Number(raw.quantity) || 1);
        if (!name || !(price > 0)) continue;
        customLines.push({ name, price, quantity, selectedOption: '' });
    }

    if (catalogLines.length === 0 && customLines.length === 0) {
        res.status(400);
        throw new Error('Agregá al menos un producto de tienda o un ítem manual.');
    }

    for (const line of catalogLines) {
        await decrementStoreItemStock(StoreItem, line);
    }

    const allLines = [
        ...catalogLines.map(({ storeItem, name, price, quantity, selectedOption }) => ({
            storeItem, name, price, quantity, selectedOption,
        })),
        ...customLines,
    ];
    const total = Math.round(
        allLines.reduce((sum, l) => sum + Number(l.price) * Number(l.quantity), 0) * 100
    ) / 100;
    if (!(total > 0)) {
        res.status(400);
        throw new Error('El total de la venta debe ser mayor a 0.');
    }

    const itemNames = allLines.map((l) => {
        const base = l.quantity > 1 ? `${l.name} x${l.quantity}` : l.name;
        return l.selectedOption ? `${base} (${l.selectedOption})` : base;
    }).join(', ');

    const buyerLabel = user
        ? `${user.nombre || ''} ${user.apellido || ''}`.trim()
        : guest;
    const orderCode = generateOrderCode();
    let storeOrder = null;

    if (user && catalogLines.length > 0) {
        storeOrder = await StoreOrder.create({
            user: user._id,
            items: catalogLines.map((l) => ({
                storeItem: l.storeItem,
                name: l.name,
                price: l.price,
                quantity: l.quantity,
                selectedOption: l.selectedOption || '',
            })),
            orderCode,
            amountTransferred: total,
            receiptUrl: '',
            method: method === 'mercadopago'
                ? 'mercadopago'
                : (method === 'efectivo' ? 'efectivo' : (method === 'manual' ? 'manual' : 'transfer')),
            status: 'delivered',
            adminNotes: customLines.length
                ? `Caja mostrador. Extra: ${customLines.map((c) => c.name).join(', ')}`
                : 'Venta de tienda registrada en caja.',
            reviewedBy: req.user._id,
            reviewedAt: new Date(),
            deliveredAt: new Date(),
        });

        if (Notification && User) {
            try {
                await sendSingleNotification(
                    Notification,
                    User,
                    user._id,
                    'Compra de tienda',
                    `Compraste en el gimnasio (${orderCode}): ${itemNames}. Total $${total.toFixed(2)}.`,
                    'store_order_paid',
                    false
                );
            } catch (error) {
                console.error('No se pudo notificar venta de tienda en caja:', error.message);
            }
        }
    }

    const desc = String(description || '').trim()
        || `Tienda ${orderCode}: ${itemNames}${user ? '' : ` · Visitante: ${guest}`}`;

    const tx = await Transaction.create({
        user: user?._id || null,
        guestName: user ? '' : guest,
        type: 'payment',
        amount: total,
        description: desc,
        createdBy: req.user._id,
        method,
        source: 'store',
        storeOrderId: storeOrder?._id || null,
        sucursal: parseObjectId(sucursalId),
        originalAmount: total,
        discountAmount: 0,
    });

    res.status(201).json({
        message: user
            ? `Venta de tienda registrada para ${buyerLabel}.`
            : `Venta de tienda registrada (visitante: ${guest}).`,
        amountPaid: total,
        orderCode,
        transactionId: tx._id,
        storeOrderId: storeOrder?._id || null,
        buyer: buyerLabel,
        items: itemNames,
    });
});

const getDiscountUsage = asyncHandler(async (req, res) => {
    const { Discount, Transaction } = getModels(req.gymDBConnection);
    const discount = await Discount.findById(req.params.id).select('name type value');
    if (!discount) {
        res.status(404);
        throw new Error('Descuento no encontrado.');
    }

    const rows = await Transaction.find({
        type: 'payment',
        discountId: discount._id,
        ...notVoided,
    })
        .populate('user', 'nombre apellido')
        .sort({ createdAt: -1 })
        .limit(100)
        .lean();

    const totalDiscount = rows.reduce((s, r) => s + (Number(r.discountAmount) || 0), 0);
    const totalSales = rows.reduce((s, r) => s + (Number(r.amount) || 0), 0);

    res.json({
        discount,
        totals: {
            uses: rows.length,
            totalDiscount,
            totalSales,
        },
        usages: rows.map((r) => ({
            _id: r._id,
            date: r.createdAt,
            amount: r.amount,
            discountAmount: r.discountAmount,
            description: r.description,
            clientName: r.user ? `${r.user.nombre || ''} ${r.user.apellido || ''}`.trim() : '—',
        })),
    });
});

const previewCajaCierre = asyncHandler(async (req, res) => {
    const { Transaction, Gasto } = getModels(req.gymDBConnection);
    const tz = req.gymTimezone || 'America/Argentina/Buenos_Aires';
    const dayStr = req.query.date
        ? moment.tz(req.query.date, tz).format('YYYY-MM-DD')
        : moment.tz(tz).format('YYYY-MM-DD');
    const bounds = getGymDayBounds(tz, dayStr);
    const sucursalId = parseObjectId(req.query.sucursal);
    const snapshot = await buildCierreSnapshot({ Transaction, Gasto, bounds, sucursalId });

    res.json({
        dayStr,
        ...snapshot,
    });
});

const createCajaCierre = asyncHandler(async (req, res) => {
    const { CajaCierre, Transaction, Gasto } = getModels(req.gymDBConnection);
    const tz = req.gymTimezone || 'America/Argentina/Buenos_Aires';
    const dayStr = req.body.date
        ? moment.tz(req.body.date, tz).format('YYYY-MM-DD')
        : moment.tz(tz).format('YYYY-MM-DD');
    const sucursalId = parseObjectId(req.body.sucursalId);
    const countedEfectivo = Number(req.body.countedEfectivo);
    if (Number.isNaN(countedEfectivo) || countedEfectivo < 0) {
        res.status(400);
        throw new Error('Indicá el efectivo contado.');
    }

    const bounds = getGymDayBounds(tz, dayStr);
    const snapshot = await buildCierreSnapshot({ Transaction, Gasto, bounds, sucursalId });
    const difference = Math.round((countedEfectivo - snapshot.expectedEfectivo) * 100) / 100;

    const query = { dayStr };
    if (sucursalId) query.sucursal = sucursalId;
    else query.$or = [{ sucursal: null }, { sucursal: { $exists: false } }];

    const existing = await CajaCierre.findOne(query);
    if (existing) {
        res.status(400);
        throw new Error('Ya hay un cierre para este día' + (sucursalId ? ' y sucursal' : '') + '.');
    }

    const cierre = await CajaCierre.create({
        dayStr,
        sucursal: sucursalId,
        expectedEfectivo: snapshot.expectedEfectivo,
        countedEfectivo,
        difference,
        ingresosByMethod: snapshot.ingresosByMethod,
        ingresosTotal: snapshot.ingresosTotal,
        gastosByMethod: snapshot.gastosByMethod,
        gastosEfectivo: snapshot.gastosEfectivo,
        gastosTotal: snapshot.gastosTotal,
        notes: req.body.notes ? String(req.body.notes).trim() : '',
        closedBy: req.user._id,
        closedAt: new Date(),
    });

    res.status(201).json({ message: 'Cierre de caja registrado.', cierre });
});

const listCajaCierres = asyncHandler(async (req, res) => {
    const { CajaCierre } = getModels(req.gymDBConnection);
    const sucursalId = parseObjectId(req.query.sucursal);
    const filter = {};
    if (sucursalId) filter.sucursal = sucursalId;
    const rows = await CajaCierre.find(filter)
        .populate('closedBy', 'nombre apellido')
        .populate('sucursal', 'nombre')
        .sort({ dayStr: -1 })
        .limit(60)
        .lean();
    res.json(rows.map((c) => ({
        _id: c._id,
        dayStr: c.dayStr,
        expectedEfectivo: c.expectedEfectivo,
        countedEfectivo: c.countedEfectivo,
        difference: c.difference,
        ingresosByMethod: c.ingresosByMethod || emptyMethodTotals(),
        ingresosTotal: c.ingresosTotal,
        gastosByMethod: c.gastosByMethod || {
            ...emptyMethodTotals(),
            efectivo: c.gastosEfectivo || 0,
        },
        gastosTotal: c.gastosTotal,
        neto: Math.round(((c.ingresosTotal || 0) - (c.gastosTotal || 0)) * 100) / 100,
        notes: c.notes,
        closedAt: c.closedAt,
        sucursalName: c.sucursal?.nombre || null,
        closedByName: c.closedBy
            ? `${c.closedBy.nombre || ''} ${c.closedBy.apellido || ''}`.trim()
            : '—',
    })));
});

const parseChargeDescription = (desc = '') => {
    const text = String(desc || '').trim();
    let match = text.match(/^(?:Cargo|Deuda) por compra: (.+) x(\d+)$/i);
    if (match) {
        return { name: match[1].trim(), quantity: Math.max(1, Number(match[2]) || 1) };
    }
    match = text.match(/^(?:Cargo|Deuda) por compra de paquete: (.+)$/i);
    if (match) {
        return { name: match[1].trim(), quantity: 1 };
    }
    match = text.match(/^(?:Cargo|Deuda) por compra: (.+)$/i);
    if (match) {
        return { name: match[1].trim(), quantity: 1 };
    }
    return null;
};

// GET /api/caja/clients/:userId/last-purchase
const getClientLastPurchase = asyncHandler(async (req, res) => {
    const { Transaction, PaymentPackage, PaymentRequest } = getModels(req.gymDBConnection);
    const userId = parseObjectId(req.params.userId);
    if (!userId) {
        res.status(400);
        throw new Error('Cliente inválido.');
    }

    const charges = await Transaction.find({
        user: userId,
        type: 'charge',
        ...notVoided,
    })
        .sort({ createdAt: -1 })
        .limit(30)
        .lean();

    if (charges.length === 0) {
        return res.json({ canRepeat: false, items: [], description: null, date: null, method: null });
    }

    const latest = charges[0];
    const latestMs = new Date(latest.createdAt).getTime();
    const sameCheckout = charges.filter((c) => {
        if (latest.paymentRequestId && c.paymentRequestId
            && String(c.paymentRequestId) === String(latest.paymentRequestId)) {
            return true;
        }
        return Math.abs(new Date(c.createdAt).getTime() - latestMs) <= 5000;
    });

    let ticketItems = [];
    if (latest.paymentRequestId) {
        const ticket = await PaymentRequest.findById(latest.paymentRequestId)
            .populate('package')
            .populate('items.package')
            .lean();
        if (ticket) {
            ticketItems = resolveTicketCart(ticket);
        }
    }

    const items = [];
    for (const charge of sameCheckout) {
        const parsed = parseChargeDescription(charge.description);
        let pkg = null;
        let quantity = parsed?.quantity || 1;

        if (charge.relatedItem?.itemId) {
            pkg = await PaymentPackage.findById(charge.relatedItem.itemId).lean();
        }

        if (!pkg && ticketItems.length > 0) {
            const byName = ticketItems.find((entry) =>
                parsed?.name && entry.pkg?.name?.toLowerCase() === parsed.name.toLowerCase()
            );
            if (byName?.pkg) {
                pkg = byName.pkg;
                quantity = byName.quantity || quantity;
            } else if (ticketItems.length === 1 && sameCheckout.length === 1) {
                pkg = ticketItems[0].pkg;
                quantity = ticketItems[0].quantity || quantity;
            }
        }

        if (!pkg && parsed?.name) {
            pkg = await PaymentPackage.findOne({
                name: parsed.name,
                isActive: true,
            }).lean();
            if (!pkg) {
                pkg = await PaymentPackage.findOne({ name: parsed.name }).lean();
            }
        }

        if (!pkg) continue;

        const existing = items.find((i) => String(i.packageId) === String(pkg._id));
        if (existing) {
            existing.quantity += quantity;
        } else {
            items.push({
                packageId: pkg._id,
                name: pkg.name,
                quantity,
                price: Number(pkg.price) || Number(charge.amount) || 0,
                isPaseLibre: !!pkg.isPaseLibre,
                isMembresia: !!pkg.isMembresia,
                isActive: pkg.isActive !== false,
            });
        }
    }

    const method = ['efectivo', 'transfer', 'mercadopago'].includes(latest.method)
        ? latest.method
        : null;

    res.json({
        canRepeat: items.length > 0 && items.every((i) => i.isActive),
        items,
        description: latest.description || null,
        date: latest.createdAt,
        method,
        amount: sameCheckout.reduce((sum, c) => sum + (Number(c.amount) || 0), 0),
    });
});

export {
    getCajaDashboard,
    createCajaSale,
    createCajaStoreSale,
    listDiscounts,
    createDiscount,
    updateDiscount,
    deleteDiscount,
    createGasto,
    updateGasto,
    deleteGasto,
    refundCajaPayment,
    getDiscountUsage,
    previewCajaCierre,
    createCajaCierre,
    listCajaCierres,
    getClientLastPurchase,
};
