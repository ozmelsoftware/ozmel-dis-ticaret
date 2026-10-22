<?php
declare(strict_types=1);

namespace App\Validator;

use App\Core\Validator;

final class ProjectionDecisionValidator extends Validator
{
    public function validate(array $input, bool $isCreate): static
    {
        // Ekle-ya-da-guncelle: dogal anahtar (order_id, sequence) her zaman gerekli.
        $this->required($input, 'orderId', 'Siparis')
             ->positiveInt($input, 'orderId', 'Siparis');
        $this->required($input, 'sequence', 'Sira')
             ->numeric($input, 'sequence', 'Sira');
        if ($isCreate && !array_key_exists('distribution', $input)) {
            $this->add('distribution', 'Dagilim gerekli');
        }
        return $this;
    }
}
