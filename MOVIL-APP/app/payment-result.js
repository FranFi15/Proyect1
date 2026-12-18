import { Redirect } from 'expo-router';
import { useAuth } from '../contexts/AuthContext';
import { VIEW_GROUP } from '../utils/roleViews';

export default function PaymentResult() {
    const { activeView } = useAuth();
    const group = VIEW_GROUP[activeView] || VIEW_GROUP.cliente;

    return <Redirect href={`/${group}/profile`} />;
}
