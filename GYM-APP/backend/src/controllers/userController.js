// src/controllers/userController.js
import getModels from '../utils/getModels.js';
import asyncHandler from 'express-async-handler'; 
import { calculateAge } from '../utils/ageUtils.js'; 
import mongoose from 'mongoose';
import { format } from 'date-fns';
import { sendSingleNotification } from './notificationController.js';
import crypto from 'crypto';
import { sendPasswordResetEmail } from '../services/emailService.js';
import { getClientSubscriptionInfo, upgradeClientPlan, checkClientLimit, countActiveClients, syncActiveClientCount, realClientFilter } from '../utils/superAdminApiClient.js';
import { enrollUserInFixedPlan } from '../services/fixedPlanEnrollment.js';


const getAllUsers = asyncHandler(async (req, res) => {
    const { User } = getModels(req.gymDBConnection);
    const { role } = req.query;
    let query = {};
    if (role) {
        query.roles = role;
    }
    // Trial guests stay on class rosters but are not listed as socios.
    if (!role || role === 'cliente') {
        Object.assign(query, realClientFilter);
    }

    const users = await User.find(query)
        .populate({ path: 'monthlySubscriptions.tipoClase', select: 'nombre' })
        .populate({ path: 'planesFijos.tipoClase', select: 'nombre' })
        .populate({ path: 'sucursales', select: 'nombre' })
        .populate({ path: 'assignedDiscountId', select: 'name type value isActive validFrom validTo' });

    const usersWithCalculatedAge = users.map(user => ({
        _id: user._id,
        nombre: user.nombre,
        apellido: user.apellido,
        email: user.email,
        roles: user.roles,
        creditosPorTipo: Object.fromEntries(user.creditosPorTipo || new Map()),
        vencimientosDetallados: user.vencimientosDetallados || [],
        clasesInscritas: user.clasesInscritas,
        balance: user.balance,
        telefonoEmergencia: user.telefonoEmergencia,
        dni: user.dni,
        fechaNacimiento: user.fechaNacimiento,
        sexo: user.sexo,
        edad: user.fechaNacimiento ? calculateAge(user.fechaNacimiento) : 'N/A',
        direccion: user.direccion,
        numeroTelefono: user.numeroTelefono,
        obraSocial: user.obraSocial,
        planesFijos: user.planesFijos || [],
        monthlySubscriptions: user.monthlySubscriptions || [],
        ordenMedicaRequerida: user.ordenMedicaRequerida,
        ordenMedicaEntregada: user.ordenMedicaEntregada,
        ordenMedicaUrl: user.ordenMedicaUrl,
        ordenMedica: user.ordenMedicaUrl,
        fotoPerfil: user.fotoPerfil,
        qrIngresoUrl: user.qrIngresoUrl,
        historialAsistencias: user.historialAsistencias || [],
        isActive: user.isActive,
        paseLibreDesde: user.paseLibreDesde,
        paseLibreHasta: user.paseLibreHasta,
        membresiaDesde: user.membresiaDesde,
        membresiaHasta: user.membresiaHasta,
        puedeGestionarEjercicios: user.puedeGestionarEjercicios || false,
        todasLasSucursales: user.todasLasSucursales !== undefined ? user.todasLasSucursales : true,
        sucursales: user.sucursales || [],
        assignedDiscountId: user.assignedDiscountId || null,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
        rmRecords: user.rmRecords || [],
    }));
    res.json(usersWithCalculatedAge);
});

const getMe = asyncHandler(async (req, res) => {
    const { User , Notification } = getModels(req.gymDBConnection);
    const user = await User.findById(req.user._id)
        .populate({ path: 'monthlySubscriptions.tipoClase', select: 'nombre' })
        .populate({ path: 'planesFijos.tipoClase', select: 'nombre' })
        .populate({ path: 'sucursales', select: 'nombre' })
        .populate({ path: 'assignedDiscountId', select: 'name type value isActive validFrom validTo' });
    
    if (user) {
        const unreadNotificationsCount = await Notification.countDocuments({
            user: user._id,
            read: false
        });
        const admin = await User.findOne({ roles: 'admin' });
        const adminPhoneNumber = admin ? admin.numeroTelefono : null;

        const userProfile = {
            _id: user._id,
            nombre: user.nombre,
            apellido: user.apellido,
            email: user.email,
            roles: user.roles,
            balance: user.balance,
            assignedDiscount: user.assignedDiscountId || null,
            creditosPorTipo: Object.fromEntries(user.creditosPorTipo || new Map()),
            clasesInscritas: user.clasesInscritas,
            telefonoEmergencia: user.telefonoEmergencia,
            dni: user.dni,
            fechaNacimiento: user.fechaNacimiento,
            sexo: user.sexo,
            edad: user.fechaNacimiento ? calculateAge(user.fechaNacimiento) : 'N/A',
            direccion: user.direccion,
            numeroTelefono: user.numeroTelefono,
            obraSocial: user.obraSocial,
            planesFijos: user.planesFijos || [],
            monthlySubscriptions: user.monthlySubscriptions.map(sub => ({
                _id: sub._id,
                tipoClase: sub.tipoClase,
                status: sub.status,
                autoRenewAmount: sub.autoRenewAmount,
                lastRenewalDate: sub.lastRenewalDate,
            })),
            pushToken: user.pushToken, 
            createdAt: user.createdAt,
            updatedAt: user.updatedAt,
            requestedSpotNotifications: user.requestedSpotNotifications || [], 
            adminPhoneNumber: adminPhoneNumber,
            unreadNotificationsCount: unreadNotificationsCount,
            isActive: user.isActive,
            paseLibreDesde: user.paseLibreDesde,
            paseLibreHasta: user.paseLibreHasta,
            membresiaDesde: user.membresiaDesde,
            membresiaHasta: user.membresiaHasta,
            puedeGestionarEjercicios: user.puedeGestionarEjercicios || false,
            todasLasSucursales: user.todasLasSucursales !== undefined ? user.todasLasSucursales : true,
            sucursales: user.sucursales || [],
            rmRecords: user.rmRecords || [],
            vencimientosDetallados: user.vencimientosDetallados || [],
            fotoPerfil: user.fotoPerfil,
            qrIngresoUrl: user.qrIngresoUrl,
            ordenMedicaUrl: user.ordenMedicaUrl,
            ordenMedica: user.ordenMedicaUrl,
            historialAsistencias: user.historialAsistencias || [],
        };
        res.json(userProfile);
    } else {
        res.status(404);
        throw new Error('Usuario no encontrado.');
    }
});

const getUserById = asyncHandler(async (req, res) => {
    const { User } = getModels(req.gymDBConnection);
    const user = await User.findById(req.params.id)
        .populate({ path: 'monthlySubscriptions.tipoClase', select: 'nombre' })
        .populate({ path: 'sucursales', select: 'nombre' })
        .populate({ path: 'assignedDiscountId', select: 'name type value isActive validFrom validTo' });
    if (user) {
        res.json(user);
    } else {
        res.status(404);
        throw new Error('Usuario no encontrado.');
    }
});

const updateUserAssignedDiscount = asyncHandler(async (req, res) => {
    const { User, Discount } = getModels(req.gymDBConnection);
    const user = await User.findById(req.params.id);
    if (!user) {
        res.status(404);
        throw new Error('Usuario no encontrado.');
    }

    const { discountId } = req.body;
    const prevDiscountId = user.assignedDiscountId || null;

    if (discountId === null || discountId === '' || discountId === undefined) {
        user.assignedDiscountId = null;
        if (prevDiscountId) {
            await Discount.updateOne(
                { _id: prevDiscountId },
                { $pull: { assignedUsers: user._id } }
            );
        }
    } else {
        const discount = await Discount.findById(discountId);
        if (!discount || !discount.isActive) {
            res.status(400);
            throw new Error('El descuento seleccionado no está disponible.');
        }
        user.assignedDiscountId = discount._id;
        if (prevDiscountId && String(prevDiscountId) !== String(discount._id)) {
            await Discount.updateOne(
                { _id: prevDiscountId },
                { $pull: { assignedUsers: user._id } }
            );
        }
        await Discount.updateOne(
            { _id: discount._id },
            { $addToSet: { assignedUsers: user._id } }
        );
        await Discount.updateMany(
            { _id: { $ne: discount._id }, assignedUsers: user._id },
            { $pull: { assignedUsers: user._id } }
        );
    }

    await user.save();
    const updated = await User.findById(user._id)
        .populate({ path: 'assignedDiscountId', select: 'name type value isActive validFrom validTo' });

    res.json({
        message: updated.assignedDiscountId
            ? 'Descuento asignado al cliente.'
            : 'Descuento quitado del cliente.',
        user: updated,
        assignedDiscount: updated.assignedDiscountId || null,
    });
});


const updateUserProfileByAdmin = asyncHandler(async (req, res) => {
    const {User} = getModels(req.gymDBConnection);

    const user = await User.findById(req.params.id);

    if (user) {
        const wasClient = user.roles.includes('cliente');

        user.nombre = req.body.nombre !== undefined ? req.body.nombre : user.nombre;
        user.apellido = req.body.apellido !== undefined ? req.body.apellido : user.apellido;
        user.email = req.body.email !== undefined ? req.body.email : user.email;
        user.telefonoEmergencia = req.body.telefonoEmergencia !== undefined ? req.body.telefonoEmergencia : user.telefonoEmergencia;
        user.dni = req.body.dni !== undefined ? req.body.dni : user.dni;
        user.fechaNacimiento = req.body.fechaNacimiento ? new Date(req.body.fechaNacimiento) : user.fechaNacimiento;
        user.sexo = req.body.sexo !== undefined ? req.body.sexo : user.sexo;
        user.direccion = req.body.direccion !== undefined ? req.body.direccion : user.direccion;
        user.numeroTelefono = req.body.numeroTelefono !== undefined ? req.body.numeroTelefono : user.numeroTelefono;
        user.obraSocial = req.body.obraSocial !== undefined ? req.body.obraSocial : user.obraSocial;

        if (req.body.puedeGestionarEjercicios !== undefined) {
            user.puedeGestionarEjercicios = req.body.puedeGestionarEjercicios;
        }

        if (req.body.ordenMedicaRequerida !== undefined) {
            user.ordenMedicaRequerida = req.body.ordenMedicaRequerida;
        }
        if (req.body.ordenMedicaEntregada !== undefined) {
            user.ordenMedicaEntregada = req.body.ordenMedicaEntregada;
        }
        if (req.body.ordenMedicaUrl !== undefined) {
            user.ordenMedicaUrl = req.body.ordenMedicaUrl;
        }
        if (req.body.todasLasSucursales !== undefined) {
            user.todasLasSucursales = req.body.todasLasSucursales;
        }
        if (req.body.sucursales !== undefined && Array.isArray(req.body.sucursales)) {
            user.sucursales = req.body.sucursales;
        }

        if (req.body.planesFijos && typeof req.body.planesFijos === 'object' && !Array.isArray(req.body.planesFijos)) {
            user.planesFijos = new Map(Object.entries(req.body.planesFijos));
        }

        let isNowClient = wasClient;

        if (req.body.roles && Array.isArray(req.body.roles)) {
            const validRoles = ['cliente', 'admin', 'profesor'];
            // Users can hold several roles (e.g. admin + profesor); drop invalid and duplicate values.
            const newRoles = [...new Set(req.body.roles.filter(role => validRoles.includes(role)))];
            if (newRoles.length > 0) { 
                user.roles = newRoles;
                isNowClient = user.roles.includes('cliente');
            } else {
                res.status(400);
                throw new Error('Roles proporcionados inválidos.');
            }
        }

        if (req.body.contraseña) { 
            user.contraseña = req.body.contraseña; 
        }

        if (!wasClient && isNowClient) {
            const liveCount = await countActiveClients(User);
            const hasSpace = await checkClientLimit(req.gymId, req.apiSecretKey, liveCount);
            if (!hasSpace) {
                res.status(403);
                throw new Error('No se puede cambiar el rol a "cliente" porque el gimnasio ha alcanzado su límite de socios activos.');
            }
        }

        const updatedUser = await user.save(); 

        if ((!wasClient && isNowClient) || (wasClient && !isNowClient)) {
            await syncActiveClientCount(User, req.gymId, req.apiSecretKey);
        }

        res.json(updatedUser);
    } else {
        res.status(404);
        throw new Error('Usuario no encontrado.');
    }
});



const deleteUser = asyncHandler(async (req, res) => {
    const { User, Clase } = getModels(req.gymDBConnection);
    const user = await User.findById(req.params.id);

    if (user) {
        const wasClient = user.roles.includes('cliente'); 

       await Clase.updateMany(
            { 
                $or: [
                    { usuariosInscritos: user._id },
                    { 'inscripcionesDetalle.user': user._id },
                    { profesores: user._id } 
                ]
            }, 
            { 
                $pull: { 
                    usuariosInscritos: user._id,
                    inscripcionesDetalle: { user: user._id },
                    profesores: user._id 
                } 
            }
        );

        await Clase.updateMany(
            { profesor: user._id },
            { $unset: { profesor: "" } } 
        );

        await user.deleteOne();

        if (wasClient) {
            await syncActiveClientCount(User, req.gymId, req.apiSecretKey);
        }

        res.json({ message: 'Usuario eliminado correctamente.' });
    } else {
        res.status(404);
        throw new Error('Usuario no encontrado.');
    }
});

const deleteMyAccount = asyncHandler(async (req, res) => {
    const { User, Clase } = getModels(req.gymDBConnection);
    const user = await User.findById(req.user._id);

    if (user) {
        const wasClient = user.roles.includes('cliente');
        
        await Clase.updateMany(
            { 
                $or: [
                    { usuariosInscritos: user._id },
                    { 'inscripcionesDetalle.user': user._id },
                    { profesores: user._id }
                ]
            }, 
            { 
                $pull: { 
                    usuariosInscritos: user._id,
                    inscripcionesDetalle: { user: user._id },
                    profesores: user._id
                } 
            }
        );

        await Clase.updateMany(
            { profesor: user._id },
            { $unset: { profesor: "" } }
        );

        await user.deleteOne();
        if (wasClient) {
            await syncActiveClientCount(User, req.gymId, req.apiSecretKey);
        }

        res.json({ message: 'Tu cuenta ha sido eliminada exitosamente.' });
    } else {
        res.status(404);
        throw new Error('Usuario no encontrado.');
    }
});

const updateUserPlan = asyncHandler(async (req, res) => {
    const { User, CreditLog, TipoClase, Notification, Transaction } = getModels(req.gymDBConnection);
    const { tipoClaseId, creditsToAdd, isSubscription, autoRenewAmount } = req.body;
    const userId = req.params.id;
    const adminId = req.user._id;

    if (!tipoClaseId) {
        return res.status(400).send('Se requiere un tipo de turno.');
    }

    const user = await User.findById(userId);
    if (!user) return res.status(404).send('Usuario no encontrado.');
    
    const tipoClase = await TipoClase.findById(tipoClaseId);
    if (!tipoClase) return res.status(404).send('Tipo de turno no encontrado.');

    // --- LÓGICA PARA AÑADIR CRÉDITOS Y GENERAR CARGO ---
    if (creditsToAdd !== undefined && Number(creditsToAdd) !== 0) {
        const creditsToAddNum = Number(creditsToAdd);
        const currentCredits = user.creditosPorTipo.get(tipoClaseId) || 0;
        const newTotal = currentCredits + creditsToAddNum;

        if (newTotal < 0) {
            return res.status(400).json({ message: 'La operación resultaría en un saldo de créditos negativo.' });
        }
        
        user.creditosPorTipo.set(tipoClaseId, newTotal);

        if (creditsToAddNum > 0) {
            // Manual add: follow tipo resetMensual (30 days) or no expiry batch tracking.
            if (tipoClase.resetMensual) {
                const fechaVto = new Date();
                fechaVto.setDate(fechaVto.getDate() + 30);
                fechaVto.setUTCHours(23, 59, 59, 999);

                if (!Array.isArray(user.vencimientosDetallados)) {
                    user.vencimientosDetallados = [];
                }
                user.vencimientosDetallados.push({
                    tipoClaseId: tipoClaseId,
                    cantidad: creditsToAddNum,
                    fechaVencimiento: fechaVto,
                    idCarga: new mongoose.Types.ObjectId().toString()
                });
            }
        } else if (creditsToAddNum < 0) {
            // --- SOLUCIÓN: Lógica para RESTAR de los vencimientos detallados ---
            let creditsToRemove = Math.abs(creditsToAddNum);
            
            // 1. Buscamos y ordenamos los lotes de este tipo de clase (los que vencen antes van primero)
            const indicesVto = user.vencimientosDetallados
                .map((v, i) => v.tipoClaseId.toString() === tipoClaseId.toString() ? i : -1)
                .filter(i => i !== -1)
                .sort((a, b) => new Date(user.vencimientosDetallados[a].fechaVencimiento) - new Date(user.vencimientosDetallados[b].fechaVencimiento));

            // 2. Vamos descontando del array hasta satisfacer la cantidad a remover
            for (let idx of indicesVto) {
                if (creditsToRemove <= 0) break;
                
                let batch = user.vencimientosDetallados[idx];
                if (batch.cantidad <= creditsToRemove) {
                    creditsToRemove -= batch.cantidad;
                    batch.cantidad = 0; // Vaciamos este lote
                } else {
                    batch.cantidad -= creditsToRemove;
                    creditsToRemove = 0; // Ya quitamos todos los necesarios
                }
            }
            
            // 3. Limpiamos los lotes que quedaron en 0 para no ensuciar la base de datos
            user.vencimientosDetallados = user.vencimientosDetallados.filter(v => v.cantidad > 0);
        }
        
        await CreditLog.create({
            user: userId, admin: adminId, amount: creditsToAddNum,
            tipoClase: tipoClaseId, newBalance: newTotal,
            reason: 'ajuste_manual_admin', details: `Ajuste manual desde panel de admin.`
        });

        const title = "Actualización de Créditos";
        const message = creditsToAddNum > 0 
            ? `Se te acreditaron ${creditsToAddNum} créditos para ${tipoClase.nombre}.`
            : `Se te descotaron ${Math.abs(creditsToAddNum)} créditos de ${tipoClase.nombre}.`;
        
        await sendSingleNotification(Notification, User, userId, title, message, 'credit_update', false);
    }

    const subscriptionIndex = user.monthlySubscriptions.findIndex(sub => sub.tipoClase.toString() === tipoClaseId);
    if (isSubscription) {
        const newSubscriptionData = { tipoClase: tipoClaseId, status: 'automatica', autoRenewAmount: autoRenewAmount || 8, lastRenewalDate: subscriptionIndex > -1 ? user.monthlySubscriptions[subscriptionIndex].lastRenewalDate : null };
        if (subscriptionIndex > -1) {
            user.monthlySubscriptions[subscriptionIndex] = newSubscriptionData;
        } else {
            user.monthlySubscriptions.push(newSubscriptionData);
            
            if (tipoClase.price > 0) {
                const chargeAmount = tipoClase.price;
                // RESTAMOS el cargo para que la deuda sea negativa
                user.balance -= chargeAmount;

                await Transaction.create({
                    user: userId,
                    type: 'charge',
                    amount: chargeAmount,
                    description: `Cargo por suscripción a ${tipoClase.nombre}`,
                    createdBy: adminId,
                });
                console.log(`Cargo de $${chargeAmount} generado para ${user.email} por nueva suscripción.`);
            }

            const title = "Suscripción Activada";
            const message = `Te has suscrito al plan mensual de ${tipoClase.nombre}. Recibirás ${autoRenewAmount} créditos cada mes.`;
            await sendSingleNotification(Notification, User, userId, title, message, 'subscription_activated', false);
        }
    } else {
        if (subscriptionIndex > -1) {
            user.monthlySubscriptions.splice(subscriptionIndex, 1);
        }
    }

    const updatedUser = await user.save();
    await updatedUser.populate({ path: 'monthlySubscriptions.tipoClase', select: 'nombre' });
    res.json(updatedUser);
});

const clearUserCredits = asyncHandler(async (req, res) => {
    const { User } = getModels(req.gymDBConnection);
    const user = await User.findById(req.params.id);
    if (user) {
        user.creditosPorTipo = new Map();
        user.vencimientosDetallados = []; // --- SOLUCIÓN: Limpiamos también este array ---
        await user.save();
        res.json({ message: 'Todos los créditos del usuario han sido eliminados.' });
    } else {
        res.status(404).send('Usuario no encontrado.');
    }
});

const removeUserSubscription = asyncHandler(async (req, res) => {
    const { User } = getModels(req.gymDBConnection);
    const { userId, tipoClaseId } = req.params;
    const user = await User.findById(userId);
    if (!user) {
        res.status(404).send('Usuario no encontrado.');
        return;
    }
    const subscriptionIndex = user.monthlySubscriptions.findIndex(sub => sub.tipoClase.toString() === tipoClaseId);
    if (subscriptionIndex > -1) {
        user.monthlySubscriptions.splice(subscriptionIndex, 1);
        await user.save();
        res.json({ message: 'Suscripción eliminada exitosamente.' });
    } else {
        res.status(404).send('Suscripción no encontrada.');
    }
});

// @desc    Función lógica para enviar notificaciones de pago mensual (sería llamada por un cron job)
// @access  Interno (No expuesto directamente vía HTTP)
const triggerMonthlyPaymentNotifications = async (req, res) => {
    const {TipoClase, User, Notification } = getModels(req.gymDBConnection);

    const users = await User.find({
        'monthlySubscriptions.status': 'automatica' 
    }).populate({ path: 'monthlySubscriptions.tipoClase', model: TipoClase, select: 'nombre' });

    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    for (const user of users) {
        for (const subscription of user.monthlySubscriptions) {
            if (subscription.status === 'automatica') {
                if (!subscription.lastRenewalDate || subscription.lastRenewalDate < startOfMonth) {
                    if (!user.creditosPorTipo || !(user.creditosPorTipo instanceof Map)) {
                        user.creditosPorTipo = new Map();
                    }
                    const currentCredits = user.creditosPorTipo.get(subscription.tipoClase._id.toString()) || 0;
                    user.creditosPorTipo.set(subscription.tipoClase._id.toString(), currentCredits + subscription.autoRenewAmount);
                    subscription.lastRenewalDate = now; 
                    
                    const notificationMessage = `Recordatorio de pago: Se ha acreditado ${subscription.autoRenewAmount} créditos para "${subscription.tipoClase.nombre}" en tu plan automático. Por favor, realiza el pago correspondiente.`;
                    await Notification.create({
                        user: user._id,
                        message: notificationMessage,
                        type: 'monthly_payment_reminder',
                        class: undefined, 
                    });
                    console.log(`Notificación de pago mensual enviada a ${user.email} para ${subscription.tipoClase.nombre}.`);
                }
            }
        }
        await user.save(); 
    }
};


const subscribeUserToPlan = asyncHandler(async (req, res) => {
    const { Clase, User, TipoClase, Notification } = getModels(req.gymDBConnection);
    const { tipoClaseId, diasDeSemana, horariosPorDia, fechaInicio, horaInicio, horaFin } = req.body;
    let { fechaFin } = req.body;
    const userId = req.params.id;

    if (!fechaFin) {
        fechaFin = fechaInicio;
    }

    const hasPerDay = Array.isArray(horariosPorDia) && horariosPorDia.length > 0;
    if (!tipoClaseId || !fechaInicio || (!hasPerDay && (!diasDeSemana || !horaInicio))) {
        res.status(400);
        throw new Error('Faltan datos para la inscripción al plan.');
    }

    const user = await User.findById(userId);
    if (!user) {
        res.status(404);
        throw new Error('Usuario no encontrado.');
    }

    try {
        const result = await enrollUserInFixedPlan({
            models: { Clase, TipoClase, Notification, User },
            user,
            tipoClaseId,
            diasDeSemana,
            horariosPorDia,
            fechaInicio,
            fechaFin,
            horaInicio,
            horaFin,
            gymTimezone: req.gymTimezone || 'America/Argentina/Buenos_Aires',
            notify: true,
        });

        res.status(200).json({
            message: `Inscripción masiva completada. El usuario fue añadido a ${result.enrolledCount} turnos.`,
        });
    } catch (error) {
        res.status(error.statusCode || 500);
        throw error;
    }
});


const removeFixedPlan = asyncHandler(async (req, res) => {
    const { User, Clase } = getModels(req.gymDBConnection);
    const { userId, planId } = req.params;

    const user = await User.findById(userId);
    if (!user) {
        res.status(404);
        throw new Error('Usuario no encontrado.');
    }

    if (Array.isArray(user.planesFijos)) {
        const planToRemove = user.planesFijos.find(p => p._id && p._id.toString() === planId);
        if (planToRemove) {
            // Liberar cupos del usuario en todas las clases futuras activas que coincidan con este plan
            const hoy = new Date();
            const futureClasses = await Clase.find({
                tipoClase: planToRemove.tipoClase,
                horaInicio: planToRemove.horaInicio,
                fecha: { $gte: hoy },
                usuariosInscritos: user._id
            });

            for (const cls of futureClasses) {
                cls.usuariosInscritos = cls.usuariosInscritos.filter(id => id.toString() !== user._id.toString());
                cls.inscripcionesDetalle = (cls.inscripcionesDetalle || []).filter(d => d.user && d.user.toString() !== user._id.toString());
                if (cls.estado === 'llena' && cls.usuariosInscritos.length < cls.capacidad) {
                    cls.estado = 'activa';
                }
                await cls.save();
            }

            // Quitar los IDs de clases futuras de user.clasesInscritas
            const futureClassIds = futureClasses.map(c => c._id.toString());
            user.clasesInscritas = (user.clasesInscritas || []).filter(id => !futureClassIds.includes(id.toString()));
        }

        user.planesFijos = user.planesFijos.filter(
            (plan) => plan._id.toString() !== planId
        );
    } else {
        console.warn(`El usuario ${userId} tenía un campo 'planesFijos' con formato incorrecto. Se ha ignorado.`);
    }

    await user.save();
    res.status(200).json({ message: 'Plan de horario fijo eliminado.' });
});
// @desc    Obtener el perfil del usuario logueado
// @route   GET /api/users/me
// @access  Private
const getUserProfile = asyncHandler(async (req, res) => {
    const { User } = getModels(req.gymDBConnection);
    const user = await User.findById(req.user._id).select('-contraseña');
    if (user) {
        const userObj = user.toObject();
        userObj.creditosPorTipo = Object.fromEntries(user.creditosPorTipo || new Map());
        res.json(userObj);
    } else {
        res.status(404).send('Usuario no encontrado.');
    }
});

// @desc    Actualizar el perfil del usuario
// @route   PUT /api/users/profile
// @access  Private
const updateUserProfile = asyncHandler(async (req, res) => {
    const { User } = getModels(req.gymDBConnection);
    const user = await User.findById(req.user._id);

    if (user) {
        // Actualizamos todos los campos que pueden venir del formulario
        user.nombre = req.body.nombre || user.nombre;
        user.apellido = req.body.apellido || user.apellido;
        user.email = req.body.email || user.email;
        user.dni = req.body.dni || user.dni;
        user.fechaNacimiento = req.body.fechaNacimiento || user.fechaNacimiento;
        user.sexo = req.body.sexo || user.sexo;
        user.numeroTelefono = req.body.numeroTelefono || user.numeroTelefono;
        user.obraSocial = req.body.obraSocial || user.obraSocial;
        user.telefonoEmergencia = req.body.telefonoEmergencia || user.telefonoEmergencia;
        user.direccion = req.body.direccion || user.direccion;
        
        const updatedUser = await user.save();
        
        res.json({
            _id: updatedUser._id,
            nombre: updatedUser.nombre,
            apellido: updatedUser.apellido,
            email: updatedUser.email,
        });
    } else {
        res.status(404);
        throw new Error('Usuario no encontrado');
    }
});

const changeUserPassword = asyncHandler(async (req, res) => {
    const { User } = getModels(req.gymDBConnection);
    const user = await User.findById(req.user._id);
    const { currentPassword, newPassword } = req.body;
    if (user && (await user.matchPassword(currentPassword))) {
        user.contraseña = newPassword;
        await user.save();
        res.json({ message: 'Contraseña actualizada con éxito.' });
    } else {
        res.status(401).send('La contraseña actual es incorrecta.');
    }
});

 

const updateUserPushToken = asyncHandler(async (req, res) => {
    const { User } = getModels(req.gymDBConnection);
    const { token } = req.body;

    const user = await User.findById(req.user._id);

    if (user) {
        user.pushToken = token;
        await user.save();
        res.status(200).json({ message: 'Push token actualizado' });
    } else {
        res.status(404);
        throw new Error('Usuario no encontrado');
    }
});
const forgotPassword = asyncHandler(async (req, res, next) => {
    const { User } = getModels(req.gymDBConnection);
    const user = await User.findOne({ email: req.body.email });

    if (!user) {
        // No revelamos si el usuario existe por seguridad.
        return res.status(200).json({ message: 'Si el correo está registrado, recibirás un enlace.' });
    }

    const resetToken = user.getResetPasswordToken();
    await user.save({ validateBeforeSave: false });

    const clientId = req.gymId;

    // --- CAMBIO CLAVE ---
    // 1. La variable de entorno ahora debe ser la URL base de tu backend.
    //    Ej: BACKEND_URL=https://api.tu-gym.com
    // 2. Construimos un enlace web (https) que apunta a nuestro propio backend.
    const webResetUrl = `${process.env.BACKEND_URL}/api/public/users/handle-reset-link/${resetToken}?clientId=${clientId}`;

    const message = `
        <h1>Has solicitado un reseteo de contraseña</h1>
        <p>Haz clic en el siguiente enlace para establecer una nueva contraseña (válido por 10 minutos):</p>
        <p>
            <a href="${webResetUrl}" clicktracking="off" style="color: #ffffff; background-color: #007bff; padding: 10px 15px; text-decoration: none; border-radius: 5px; display: inline-block;">
                Resetear Contraseña
            </a>
        </p>
        <p style="font-size: 12px;">Si el botón no funciona, copia y pega la siguiente URL en tu navegador:</p>
        <p style="font-size: 12px; word-break: break-all;">${webResetUrl}</p>
    `;

    try {
        await sendPasswordResetEmail({
            to: user.email,
            subject: 'Instrucciones para Resetear tu Contraseña',
            html: message,
        });

        res.status(200).json({ success: true, data: 'Email enviado' });

    } catch (err) {
        console.error(err);
        user.resetPasswordToken = undefined;
        user.resetPasswordExpire = undefined;
        await user.save({ validateBeforeSave: false });

        res.status(503).json({
            success: false,
            message: 'El servicio de correo no está disponible en este momento. Por favor, inténtalo de nuevo más tarde.'
        });
    }
});
const resetPassword = asyncHandler(async (req, res, next) => {
    const { User } = getModels(req.gymDBConnection);

    // 1. Hashea el token que viene de la URL para poder compararlo con el de la BD
    const resetPasswordToken = crypto
        .createHash('sha256')
        .update(req.params.token)
        .digest('hex');

    // 2. Busca al usuario que tenga ese token y que no haya expirado
    const user = await User.findOne({
        resetPasswordToken,
        resetPasswordExpire: { $gt: Date.now() }, // $gt -> "greater than" (mayor que)
    });

    if (!user) {
        res.status(400);
        throw new Error('El token es inválido o ha expirado.');
    }

    // 3. Establece la nueva contraseña y limpia los campos de reseteo
    user.contraseña = req.body.password; // La contraseña se hashea automáticamente por el hook 'pre-save' del modelo
    user.resetPasswordToken = undefined;
    user.resetPasswordExpire = undefined;
    
    await user.save();

    res.status(200).json({
        success: true,
        message: 'Contraseña actualizada con éxito.',
    });
});

const handleResetLink = asyncHandler(async (req, res, next) => {
    const { resettoken } = req.params;
    const { clientId } = req.query;

    if (!process.env.WEB_APP_URL) {
         return res.status(500).send('Error de configuración del servidor.');
    }

    const redirectUrl = `${process.env.WEB_APP_URL}?token=${resettoken}&clientId=${clientId}`;

    console.log('Redirigiendo a la Web:', redirectUrl);
    
    res.redirect(302, redirectUrl);
});

const requestPlanUpgrade = asyncHandler(async (req, res) => {
    const result = await upgradeClientPlan(req.gymId, req.apiSecretKey);
    res.json(result);
});

const getSubscriptionInfo = asyncHandler(async (req, res) => {
    const { User } = getModels(req.gymDBConnection);
    const subInfo = await getClientSubscriptionInfo(req.gymId, req.apiSecretKey);
    const liveCount = await countActiveClients(User);

    // Keep Super Admin in sync with the real gym DB count.
    if (liveCount !== subInfo.clientCount) {
        await syncActiveClientCount(User, req.gymId, req.apiSecretKey);
    }

    res.json({
        ...subInfo,
        clientCount: liveCount,
    });
});

const updateUserStatus = asyncHandler(async (req, res) => {
    const { User } = getModels(req.gymDBConnection);
    const { isActive } = req.body; 

    if (typeof isActive !== 'boolean') {
        res.status(400);
        throw new Error("Se requiere un valor booleano para 'isActive'.");
    }

    const user = await User.findById(req.params.id);

    if (!user) {
        res.status(404);
        throw new Error('Usuario no encontrado');
    }

    const wasClient = user.roles.includes('cliente');
    const isChangingStatus = user.isActive !== isActive;

    user.isActive = isActive;

    if (isActive === false) {
        user.monthlySubscriptions = []; 
        user.planesFijos = []; 
    }

    await user.save();

    if (wasClient && isChangingStatus) {
        if (isActive === true) {
            const liveCount = await countActiveClients(User);
            // liveCount still includes this user if already saved as active above —
            // check against limit using count BEFORE this reactivation: liveCount - 1
            const hasSpace = await checkClientLimit(req.gymId, req.apiSecretKey, liveCount - 1);
            if (!hasSpace) {
                user.isActive = false; 
                await user.save();
                res.status(403);
                throw new Error('No se puede reactivar al cliente, el gimnasio ha alcanzado su límite del plan.');
            }
        }
        await syncActiveClientCount(User, req.gymId, req.apiSecretKey);
    }

    res.json({ 
        message: 'Estado del usuario actualizado correctamente.',
        user: { 
            _id: user._id,
            isActive: user.isActive,
        }
    });
});

const updateUserPaseLibre = asyncHandler(async (req, res) => {
    const { User, Notification } = getModels(req.gymDBConnection);
    const { paseLibreDesde, paseLibreHasta } = req.body;
    
    const user = await User.findById(req.params.id);

    if (!user) {
        res.status(404);
        throw new Error('Usuario no encontrado.');
    }

    user.paseLibreDesde = paseLibreDesde ? new Date(paseLibreDesde) : undefined;

    if (paseLibreHasta) {
        const hasta = new Date(paseLibreHasta);
        hasta.setUTCHours(23, 59, 59, 999);

        user.paseLibreHasta = hasta;
    } else {
        user.paseLibreHasta = undefined;
    }

    await user.save();

   if (paseLibreDesde && paseLibreHasta) {
        const title = "¡Tienes un Pase Libre!";
        const message = `Tu nuevo Pase Libre es válido desde el ${format(new Date(paseLibreDesde), 'dd/MM/yyyy')} hasta el ${format(new Date(paseLibreHasta), 'dd/MM/yyyy')}.`;
        try {
            await sendSingleNotification(Notification, User, user._id, title, message, 'pase_libre_update');
        } catch (error) {
            console.error("Error enviando notificación de pase libre:", error);
        }
    }

    res.json({
        message: 'El Pase Libre del usuario ha sido actualizado.',
        user: {
            _id: user._id,
            nombre: user.nombre,
            paseLibreDesde: user.paseLibreDesde,
            paseLibreHasta: user.paseLibreHasta,
        }
    });
});
const removeUserPaseLibre = asyncHandler(async (req, res) => {
    const { User, } = getModels(req.gymDBConnection);
    
    const user = await User.findById(req.params.id);

    if (!user) {
        res.status(404);
        throw new Error('Usuario no encontrado.');
    }

    user.paseLibreDesde = null;
    user.paseLibreHasta = null;

    await user.save();


    res.json({ message: 'El Pase Libre del usuario ha sido eliminado.' });
});

const updateUserMembresia = asyncHandler(async (req, res) => {
    const { User, Notification } = getModels(req.gymDBConnection);
    const { membresiaDesde, membresiaHasta } = req.body;
    
    const user = await User.findById(req.params.id);

    if (!user) {
        res.status(404);
        throw new Error('Usuario no encontrado.');
    }

    user.membresiaDesde = membresiaDesde ? new Date(membresiaDesde) : undefined;

    if (membresiaHasta) {
        const hasta = new Date(membresiaHasta);
        hasta.setUTCHours(23, 59, 59, 999);
        user.membresiaHasta = hasta;
    } else {
        user.membresiaHasta = undefined;
    }

    await user.save();

    if (membresiaDesde && membresiaHasta) {
        const title = "¡Tienes una Membresía activa!";
        const message = `Tu Membresía de acceso por QR es válida desde el ${format(new Date(membresiaDesde), 'dd/MM/yyyy')} hasta el ${format(new Date(membresiaHasta), 'dd/MM/yyyy')}.`;
        try {
            await sendSingleNotification(Notification, User, user._id, title, message, 'membresia_update');
        } catch (error) {
            console.error("Error enviando notificación de membresía:", error);
        }
    }

    res.json({
        message: 'La Membresía del usuario ha sido actualizada.',
        user: {
            _id: user._id,
            nombre: user.nombre,
            membresiaDesde: user.membresiaDesde,
            membresiaHasta: user.membresiaHasta,
        }
    });
});

const removeUserMembresia = asyncHandler(async (req, res) => {
    const { User } = getModels(req.gymDBConnection);
    
    const user = await User.findById(req.params.id);

    if (!user) {
        res.status(404);
        throw new Error('Usuario no encontrado.');
    }

    user.membresiaDesde = null;
    user.membresiaHasta = null;

    await user.save();

    res.json({ message: 'La Membresía del usuario ha sido eliminada.' });
});

const updateRMs = asyncHandler(async (req, res) => {
    const { User } = getModels(req.gymDBConnection);
    

    const user = await User.findById(req.user._id);
    if (user) {
        user.rmRecords = req.body.rmRecords; 

        user.markModified('rmRecords'); 

        const updatedUser = await user.save();
        
        
        res.json(updatedUser.rmRecords);
    } else {
        res.status(404);
        throw new Error('Usuario no encontrado');
    }
});

const getFinancialStats = asyncHandler(async (req, res) => {
    const { User } = getModels(req.gymDBConnection);

    // MongoDB Aggregation:
    // 1. Filtramos solo los usuarios que son 'cliente'.
    // 2. Filtramos solo los que tienen balance NEGATIVO (menor a 0).
    // 3. Sumamos esos balances.
    const stats = await User.aggregate([
        { 
            $match: { 
                roles: 'cliente',
                balance: { $lt: 0 } // Solo deudores
            } 
        },
        { 
            $group: { 
                _id: null, 
                totalDebt: { $sum: "$balance" },
                debtorCount: { $sum: 1 } // De paso contamos cuántos deben
            } 
        }
    ]);

    // Si no hay deudores, stats estará vacío
    const totalDebt = stats.length > 0 ? stats[0].totalDebt : 0;
    const debtorCount = stats.length > 0 ? stats[0].debtorCount : 0;

    res.json({
        totalDebt: Math.abs(totalDebt),
        debtorCount
    });
});

const uploadOrdenMedica = asyncHandler(async (req, res) => {
    const { User } = getModels(req.gymDBConnection);

    let ordenMedicaUrl = null;
    if (req.file) {
        ordenMedicaUrl = req.file.secure_url || req.file.path || req.file.url;
    }

    if (!ordenMedicaUrl) {
        res.status(400);
        throw new Error('La imagen de la orden médica es obligatoria.');
    }

    const user = await User.findById(req.user._id);
    if (!user) {
        res.status(404);
        throw new Error('Usuario no encontrado.');
    }

    user.ordenMedicaUrl = ordenMedicaUrl;
    user.ordenMedicaEntregada = true;
    await user.save();

    res.status(200).json({
        success: true,
        message: 'Orden médica subida correctamente',
        ordenMedicaUrl,
        user
    });
});

const uploadFotoPerfil = asyncHandler(async (req, res) => {
    const { User } = getModels(req.gymDBConnection);

    let fotoPerfilUrl = null;
    if (req.file) {
        fotoPerfilUrl = req.file.secure_url || req.file.path || req.file.url;
    }

    if (!fotoPerfilUrl) {
        res.status(400);
        throw new Error('La imagen de perfil es obligatoria.');
    }

    const user = await User.findById(req.user._id);
    if (!user) {
        res.status(404);
        throw new Error('Usuario no encontrado.');
    }

    user.fotoPerfil = fotoPerfilUrl;
    await user.save();

    res.status(200).json({
        success: true,
        message: 'Foto de perfil actualizada correctamente',
        fotoPerfil: fotoPerfilUrl,
        user
    });
});

const uploadQrIngresoAdmin = asyncHandler(async (req, res) => {
    const { User } = getModels(req.gymDBConnection);

    const qrUrl = req.file?.secure_url || req.file?.path || req.file?.url;
    if (!qrUrl) {
        res.status(400);
        throw new Error('No se ha subido ningún archivo.');
    }

    const user = await User.findById(req.params.id);
    if (!user) {
        res.status(404);
        throw new Error('Usuario no encontrado.');
    }

    user.qrIngresoUrl = qrUrl;
    await user.save();

    res.status(200).json({
        success: true,
        message: 'QR de ingreso actualizado correctamente',
        qrIngresoUrl: qrUrl,
        user
    });
});

const postponeUserVencimientos = asyncHandler(async (req, res) => {
    const { User, Notification, TipoClase } = getModels(req.gymDBConnection);
    const userId = req.params.id;
    const { days, target } = req.body || {};

    const daysNum = Number(days);
    if (!Number.isFinite(daysNum) || daysNum === 0) {
        res.status(400);
        throw new Error('Indicá cuántos días posponer (número distinto de 0).');
    }

    const targetType = target?.type;
    if (!['credit_batch', 'pase', 'membresia'].includes(targetType)) {
        res.status(400);
        throw new Error('Elegí qué vencimiento posponer (crédito, acceso libre o membresía).');
    }

    const user = await User.findById(userId);
    if (!user) {
        res.status(404);
        throw new Error('Usuario no encontrado.');
    }

    const ms = daysNum * 24 * 60 * 60 * 1000;
    let label = '';
    let newDate = null;

    if (targetType === 'credit_batch') {
        const batchId = target.batchId ? String(target.batchId) : '';
        if (!batchId) {
            res.status(400);
            throw new Error('Elegí el lote de créditos a posponer.');
        }
        const batch = (user.vencimientosDetallados || []).find((b) =>
            b?._id?.toString() === batchId || String(b?.idCarga || '') === batchId
        );
        if (!batch || !batch.fechaVencimiento) {
            res.status(404);
            throw new Error('No se encontró ese lote de créditos con vencimiento.');
        }
        batch.fechaVencimiento = new Date(new Date(batch.fechaVencimiento).getTime() + ms);
        user.markModified('vencimientosDetallados');
        newDate = batch.fechaVencimiento;

        let tipoName = 'créditos';
        try {
            const tipo = await TipoClase.findById(batch.tipoClaseId).select('nombre');
            if (tipo?.nombre) tipoName = tipo.nombre;
        } catch (_) { /* ignore */ }
        label = `lote de ${tipoName} (${batch.cantidad || 0})`;
    } else if (targetType === 'pase') {
        if (!user.paseLibreHasta) {
            res.status(400);
            throw new Error('El socio no tiene acceso libre con vencimiento.');
        }
        user.paseLibreHasta = new Date(new Date(user.paseLibreHasta).getTime() + ms);
        newDate = user.paseLibreHasta;
        label = 'acceso libre';
    } else if (targetType === 'membresia') {
        if (!user.membresiaHasta) {
            res.status(400);
            throw new Error('El socio no tiene membresía con vencimiento.');
        }
        user.membresiaHasta = new Date(new Date(user.membresiaHasta).getTime() + ms);
        newDate = user.membresiaHasta;
        label = 'membresía';
    }

    await user.save();

    const direction = daysNum > 0
        ? `pospuso ${daysNum} día(s)`
        : `adelantó ${Math.abs(daysNum)} día(s)`;
    const formatted = newDate ? format(newDate, 'dd/MM/yyyy') : '';

    try {
        await sendSingleNotification(
            Notification,
            User,
            userId,
            'Vencimiento actualizado',
            `El administrador ${direction} el vencimiento de ${label}${formatted ? ` (nuevo: ${formatted})` : ''}.`,
            'credit_update',
            false
        );
    } catch (e) {
        console.error('No se pudo notificar el aplazamiento de vencimientos:', e.message);
    }

    res.json({
        message: `Listo: se ${direction} ${label}${formatted ? `. Nueva fecha: ${formatted}` : '.'}`,
        vencimientosDetallados: user.vencimientosDetallados || [],
        paseLibreHasta: user.paseLibreHasta || null,
        membresiaHasta: user.membresiaHasta || null,
    });
});

export {
    getAllUsers,
    getUserById,
    getMe,
    deleteUser,
    deleteMyAccount,
    updateUserProfileByAdmin,
    updateUserPlan, 
    triggerMonthlyPaymentNotifications, 
    clearUserCredits,
    removeUserSubscription,
    subscribeUserToPlan,
    removeFixedPlan,
    getUserProfile,
    updateUserProfile,
    changeUserPassword,
    updateUserPushToken,
    forgotPassword,
    resetPassword,
    handleResetLink,
    requestPlanUpgrade,
    getSubscriptionInfo,
    updateUserStatus,
    updateUserPaseLibre,
    removeUserPaseLibre,
    updateUserMembresia,
    removeUserMembresia,
    updateRMs,
    getFinancialStats,
    uploadOrdenMedica,
    uploadFotoPerfil,
    uploadQrIngresoAdmin,
    updateUserAssignedDiscount,
    postponeUserVencimientos,
};
