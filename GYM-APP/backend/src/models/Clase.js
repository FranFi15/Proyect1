// src/models/Class.js
import mongoose from 'mongoose';

const classSchema = new mongoose.Schema({
    nombre: {
        type: String,
        required: false,
        default: 'Turno'
    },
    tipoClase: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'TipoClase',
        required: true,
    },
    horaInicio: {
        type: String,
        required: true, // Requerido para todas las clases
    },
    horaFin: {
        type: String,
        required: true, // Requerido para todas las clases
    },
    capacidad: {
        type: Number,
        required: true,
        default: 0,
    },
    /** When true, public trial users may enroll in this class. Default on to match prior open trial behavior. */
    permiteUsuariosPrueba: {
        type: Boolean,
        default: true,
    },
    /** When true, only admins can enroll/unenroll clients in this class; clients cannot self-enroll or self-unenroll. */
    soloInscripcionAdmin: {
        type: Boolean,
        default: false,
    },
    profesor: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: false,
    },
    profesores: [{ 
        type: mongoose.Schema.Types.ObjectId, 
        ref: 'User' 
    }],
    tipoInscripcion: {
        type: String,
        enum: ['libre', 'fijo'],
        default: 'libre',
    },
    usuariosInscritos: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
    }],
    asistencias: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
    }],
    inscripcionesDetalle: [{
        user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        tipoCreditoUsado: { type: mongoose.Schema.Types.ObjectId, ref: 'TipoClase' }, 
        fechaInscripcion: { type: Date, default: Date.now },
        fechaVencimientoCredito: { type: Date },
        _id: false 
    }],
     waitlist: [{ // Array of user IDs who are on the waiting list for this class
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
    }],
    fecha: { // Para clases 'libre'
        type: Date,
        required: false,
    },
    diaDeSemana: { // Para todas las clases, pero especialmente para 'fijo'
        type: [{ type: String }], // DEBE SER UN ARRAY DE STRINGS
    },
    rrule: { // Solo para clases 'fijo'
        type: String 
    },
    // --- FIN DE CAMPOS CORREGIDOS ---
    estado: {
        type: String,
        enum: ['activa', 'cancelada', 'llena'],
        default: 'activa',
    },
    sucursal: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Sucursal',
        required: false
    },
}, {
    timestamps: true,
});
// Exporta una función que devuelve el modelo para una conexión de DB específica
export default (gymDBConnection) => {
    // Si el modelo ya ha sido compilado en esta conexión, reutilizarlo
    if (gymDBConnection.models.Class) {
        return gymDBConnection.models.Class;
    }
    return gymDBConnection.model('Class', classSchema);
};
