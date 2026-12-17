<?php
declare(strict_types=1);

namespace App\Validator;

use App\Core\Validator;

final class ReportRecipientValidator extends Validator
{
    public function validate(array $input, bool $isCreate): static
    {
        if ($isCreate || array_key_exists('name', $input)) {
            $this->required($input, 'name', 'Ad');
        }
        $this->maxLength($input, 'name', 120, 'Ad')
             ->maxLength($input, 'email', 190, 'E-posta')
             ->email($input, 'email', 'E-posta')
             ->maxLength($input, 'phone', 32, 'Telefon')
             ->maxLength($input, 'note', 255, 'Not');
        foreach (['viaEmail', 'viaWhatsapp', 'repProduction', 'repOrders', 'repStock', 'isActive'] as $b) {
            $this->boolean($input, $b, $b);
        }
        return $this;
    }

    /** Kanal secildiyse adresi zorunlu (birlesik kayit uzerinden; guncellemede de). */
    public function channels(array $merged): static
    {
        if (!empty($merged['via_email']) && trim((string) ($merged['email'] ?? '')) === '') {
            $this->add('email', 'E-posta ile gonderim icin e-posta adresi gerekli');
        }
        if (!empty($merged['via_whatsapp']) && trim((string) ($merged['phone'] ?? '')) === '') {
            $this->add('phone', 'WhatsApp icin telefon gerekli');
        }
        return $this;
    }
}
